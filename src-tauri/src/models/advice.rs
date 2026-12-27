// Explanations use a fixed, general question. Never forward a filename,
// device, counter, suggestion text, command, credential or account.
use super::{valid, Model, UNAVAILABLE};
use futures_util::future::{AbortHandle, Abortable};
use serde::Serialize;
use std::path::Path;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

#[derive(Default)]
pub struct Advice {
    enabled: AtomicBool,
    pending: Mutex<Option<AbortHandle>>,
}
#[derive(Serialize)]
pub struct Choice {
    pub name: String,
    pub digest: String,
}
const BLOCKED: &str = "Локальные пояснения отключены или модель недоступна";
fn topic(key: &str) -> Option<&'static str> {
    Some(match key {
        "space" => "low free storage",
        "memory" => "high RAM usage and available memory",
        "cpu" => "sustained CPU usage",
        "disk" => "why to back up when storage health reports a warning",
        "power" => "low battery while unplugged",
        "temperature" => "how to interpret an individual temperature threshold",
        "capacity" => "the difference between design and full charge capacity",
        "recycle" => "reviewing a large Windows Recycle Bin",
        "startup" => "a missing startup program",
        "duplicates" => "manually reviewing byte-identical copies",
        "update" => "checking the installed version after an update",
        "cleanup" => "reviewing temporary files",
        _ => return None,
    })
}
fn question(key: &str, english: bool) -> Option<String> {
    let subject = topic(key)?;
    let language = if english { "English" } else { "Russian" };
    Some(format!("In {language}, give a general explanation in two short sentences of {subject} in Windows. No commands, links, diagnoses or instructions to delete data. Plain text."))
}
fn local(root: &Path, model: &Model) -> bool {
    if !valid(model)
        || model.name.to_ascii_lowercase().contains("cloud")
        || model.size < 1024 * 1024
        || !crate::protection::local_path(root)
        || !crate::valid(root)
    {
        return false;
    }
    let Some((name, tag)) = model.name.split_once(':') else {
        return false;
    };
    if name.contains(['/', ':']) || tag.contains(['/', ':']) || name.is_empty() || tag.is_empty() {
        return false;
    }
    let file = root
        .join("manifests/registry.ollama.ai/library")
        .join(name)
        .join(tag);
    if !crate::valid(&file)
        || !file
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= 1024 * 1024)
    {
        return false;
    }
    let Ok(data) = std::fs::read(&file) else {
        return false;
    };
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(&data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    if digest != model.digest {
        return false;
    }
    let Ok(metadata) = serde_json::from_slice::<serde_json::Value>(&data) else {
        return false;
    };
    if !metadata["remote_model"].is_null() || !metadata["remote_host"].is_null() {
        return false;
    }
    metadata["layers"].as_array().is_some_and(|layers| {
        layers.iter().any(|entry| {
            if entry["mediaType"] != "application/vnd.ollama.image.model" {
                return false;
            }
            let Some(part) = entry["digest"]
                .as_str()
                .and_then(|s| s.strip_prefix("sha256:"))
            else {
                return false;
            };
            if part.len() != 64 || !part.bytes().all(|c| c.is_ascii_hexdigit()) {
                return false;
            }
            let blob = root.join("blobs").join(format!("sha256-{part}"));
            crate::valid(&blob)
                && blob.metadata().is_ok_and(|m| {
                    m.is_file() && m.len() >= 1024 * 1024 && Some(m.len()) == entry["size"].as_u64()
                })
        })
    })
}
impl Advice {
    pub fn enable(&self, value: bool) {
        self.enabled.store(value, Ordering::Release);
        if !value {
            if let Ok(job) = self.pending.lock() {
                if let Some(token) = job.as_ref() {
                    token.abort();
                }
            }
        }
    }
    fn allowed(&self) -> Result<(), String> {
        self.enabled
            .load(Ordering::Acquire)
            .then_some(())
            .ok_or_else(|| BLOCKED.into())
    }
    pub async fn choices(&self) -> Result<Vec<Choice>, String> {
        self.allowed()?;
        let Some(root) = crate::resources::models_root() else {
            return Err(BLOCKED.into());
        };
        let data = super::list().await?;
        self.allowed()?;
        Ok(data
            .models
            .into_iter()
            .filter(|m| local(&root, m))
            .map(|m| Choice {
                name: m.name,
                digest: m.digest,
            })
            .collect())
    }
    pub async fn answer(&self, key: &str, digest: &str, english: bool) -> Result<String, String> {
        self.allowed()?;
        let prompt = question(key, english).ok_or(BLOCKED)?;
        let (abort, registration) = AbortHandle::new_pair();
        {
            let mut active = self.pending.lock().map_err(|_| BLOCKED)?;
            if active.is_some() {
                return Err(BLOCKED.into());
            }
            *active = Some(abort)
        }
        let result = Abortable::new(
            async {
                let selected = self
                    .choices()
                    .await?
                    .into_iter()
                    .find(|m| m.digest == digest)
                    .ok_or(BLOCKED)?;
                self.allowed()?;
                generate(&selected.name, prompt).await
            },
            registration,
        )
        .await;
        self.pending.lock().map_err(|_| BLOCKED)?.take();
        result.map_err(|_| BLOCKED)?
    }
}
#[cfg(windows)]
async fn generate(name: &str, prompt: String) -> Result<String, String> {
    let payload = serde_json::json!({"model":name,"prompt":prompt,"stream":false,"think":false,"keep_alive":0,"options":{"num_predict":180,"temperature":0.1}});
    let mut response = super::client()?
        .post("http://127.0.0.1:11434/api/generate")
        .timeout(std::time::Duration::from_secs(55))
        .header("Content-Type", "application/json")
        .body(payload.to_string())
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    if !response.status().is_success() {
        return Err(UNAVAILABLE.into());
    }
    let mut bytes = Vec::new();
    while let Some(b) = response.chunk().await.map_err(|_| UNAVAILABLE)? {
        if bytes.len() + b.len() > 256 * 1024 {
            return Err(UNAVAILABLE.into());
        }
        bytes.extend_from_slice(&b)
    }
    let body: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| UNAVAILABLE)?;
    let text = body["response"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() < 6000)
        .ok_or(UNAVAILABLE)?;
    Ok(text.to_string())
}
#[cfg(not(windows))]
async fn generate(_: &str, _: String) -> Result<String, String> {
    Err(UNAVAILABLE.into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn topics_are_fixed_and_off_by_default() {
        assert!(Advice::default().allowed().is_err());
        assert!(question("C:/Users/Example/private", true).is_none());
        assert!(question("space", false).unwrap().contains("Russian"));
        let advice = Advice::default();
        advice.enable(true);
        let (abort, _) = AbortHandle::new_pair();
        *advice.pending.lock().unwrap() = Some(abort.clone());
        advice.enable(false);
        assert!(abort.is_aborted());
        assert!(advice.allowed().is_err())
    }
}
