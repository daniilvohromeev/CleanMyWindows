// The local Ollama endpoint serves explicit inventory and optional advice requests.
// No proxy, redirects, custom hosts, API keys or uploaded file content.
pub mod advice;
pub mod layers;
pub mod studio;
use serde::{Deserialize, Serialize};
#[derive(Clone, Deserialize, Serialize, Default, Debug, PartialEq, Eq)]
#[serde(default)]
pub struct Details {
    pub family: String,
    pub parameter_size: String,
    pub quantization_level: String,
    pub format: String,
}
#[cfg(windows)]
use std::collections::HashSet;
const UNAVAILABLE: &str = "Локальный сервис Ollama недоступен. Запустите Ollama и обновите список.";
const CHANGED: &str = "Модель изменилась или используется. Обновите список.";
#[derive(Clone, Deserialize, Serialize, Debug, PartialEq, Eq)]
pub struct Model {
    pub name: String,
    pub digest: String,
    pub size: u64,
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub details: Details,
    #[serde(default)]
    pub size_vram: Option<u64>,
    #[serde(default)]
    pub shared: bool,
}
#[cfg(windows)]
#[derive(Deserialize)]
struct Reply {
    models: Vec<Model>,
}
#[derive(Serialize, Clone, Default)]
pub struct Plan {
    pub token: String,
    pub models: Vec<Model>,
}

fn valid(model: &Model) -> bool {
    !model.name.is_empty()
        && model.name.len() <= 256
        && model
            .name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b':' | b'/' | b'-' | b'_'))
        && !model.name.contains("..")
        && model.digest.len() == 64
        && model.digest.bytes().all(|c| c.is_ascii_hexdigit())
        && model.size > 0
}
#[derive(Serialize)]
pub struct Catalog {
    #[serde(flatten)]
    pub plan: Plan,
    pub layers: std::collections::BTreeMap<String, layers::Usage>,
}
impl Plan {
    pub fn approve(&self, token: &str, digest: &str, name: &str) -> Result<Model, String> {
        if self.token.is_empty() || self.token != token {
            return Err(CHANGED.into());
        }
        self.models
            .iter()
            .find(|m| valid(m) && m.name == name && m.digest == digest && !m.active)
            .cloned()
            .ok_or_else(|| CHANGED.into())
    }
}
#[cfg(windows)]
fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|_| UNAVAILABLE.into())
}
#[cfg(windows)]
async fn get(endpoint: &str) -> Result<Vec<Model>, String> {
    let mut response = client()?
        .get(format!("http://127.0.0.1:11434/api/{endpoint}"))
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    if !response.status().is_success() {
        return Err(UNAVAILABLE.into());
    }
    let mut data = Vec::new();
    while let Some(bytes) = response.chunk().await.map_err(|_| UNAVAILABLE)? {
        if data.len() + bytes.len() > 4 * 1024 * 1024 {
            return Err(UNAVAILABLE.into());
        }
        data.extend_from_slice(&bytes);
    }
    Ok(serde_json::from_slice::<Reply>(&data)
        .map_err(|_| UNAVAILABLE)?
        .models)
}
pub async fn list() -> Result<Plan, String> {
    #[cfg(windows)]
    {
        let mut models = get("tags").await?;
        let running = get("ps").await?;
        let vram: std::collections::HashMap<_, _> = running
            .iter()
            .filter_map(|m| Some((m.digest.clone(), m.size_vram?)))
            .collect();
        let active = running
            .into_iter()
            .map(|m| m.digest)
            .collect::<HashSet<_>>();
        let mut counts = std::collections::HashMap::<String, usize>::new();
        for row in &models {
            *counts.entry(row.digest.clone()).or_default() += 1
        }
        for model in &mut models {
            model.size_vram = vram.get(&model.digest).copied();
            model.shared = counts[&model.digest] > 1;
            model.active = active.contains(&model.digest) || !valid(model)
        }
        models.sort_by_key(|m| std::cmp::Reverse(m.size));
        Ok(Plan {
            models,
            token: crate::now().to_string(),
        })
    }
    #[cfg(not(windows))]
    Err(UNAVAILABLE.into())
}
pub async fn remove(item: &Model, rules: crate::protection::Rules) -> Result<(), String> {
    if rules.product("", "Ollama")
        || crate::resources::models_root().is_none_or(|p| rules.intersects(&p))
    {
        return Err(crate::protection::LOCKED.into());
    }
    if item.active || !valid(item) {
        return Err(CHANGED.into());
    }
    #[cfg(windows)]
    {
        let before = list().await?;
        if !before.models.contains(item) {
            return Err(CHANGED.into());
        }
        let result = client()?
            .delete("http://127.0.0.1:11434/api/delete")
            .header("Content-Type", "application/json")
            .body(serde_json::json!({"model":item.name}).to_string())
            .send()
            .await
            .map_err(|_| UNAVAILABLE)?;
        if !result.status().is_success() {
            return Err("Ollama не подтвердила удаление модели".into());
        }
        if list().await?.models.iter().any(|m| m.name == item.name) {
            return Err("Ollama не подтвердила удаление модели".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    Err(UNAVAILABLE.into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuse_active_unlisted_or_changed_model() {
        let model = Model {
            name: "example:small".into(),
            digest: "d".repeat(64),
            size: 32,
            active: false,
            details: Default::default(),
            size_vram: None,
            shared: false,
        };
        let mut plan = Plan {
            token: "current".into(),
            models: vec![model.clone()],
        };
        assert_eq!(
            plan.approve("current", &model.digest, &model.name).unwrap(),
            model
        );
        assert!(plan.approve("old", &model.digest, &model.name).is_err());
        assert!(plan
            .approve("current", &"a".repeat(64), &model.name)
            .is_err());
        assert!(plan.approve("current", &model.digest, "other").is_err());
        plan.models[0].active = true;
        assert!(plan.approve("current", &model.digest, &model.name).is_err())
    }
}
