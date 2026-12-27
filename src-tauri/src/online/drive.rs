use super::{
    auth, digest, google, graph, number, required, text, time, Client, Error, Grant, Network,
    Provider, Registry, Result,
};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use url::Url;

const MS_FIELDS:&str="id,name,size,folder,file,remoteItem,webUrl,shared,package,deleted,specialFolder,lastModifiedDateTime,eTag,parentReference";
const GOOGLE_FIELDS:&str="id,name,mimeType,parents,size,modifiedTime,version,ownedByMe,shared,trashed,capabilities(canTrash),driveId,shortcutDetails";
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct File {
    pub key: String,
    pub name: String,
    pub folder: bool,
    pub shared: bool,
    pub size: Option<u64>,
    pub modified: Option<String>,
    pub removable: bool,
    #[serde(skip)]
    id: String,
    #[serde(skip)]
    url: String,
    #[serde(skip)]
    rev: String,
    #[serde(skip)]
    parent: String,
}
#[derive(Clone, Debug)]
struct Folder {
    key: String,
    name: String,
    id: String,
    shared: bool,
}
#[derive(Serialize, Debug)]
pub struct Page {
    pub account: String,
    pub folder: String,
    pub trail: Vec<(String, String)>,
    pub files: Vec<File>,
    pub more: bool,
    pub checked: u64,
    pub count: usize,
    pub skipped: usize,
    pub partial: bool,
}
#[derive(Default)]
pub(super) struct Inventory {
    trail: Vec<Folder>,
    rows: BTreeMap<String, File>,
    cursor: Option<String>,
    seen: HashSet<String>,
    skipped: usize,
    partial: bool,
    review: Option<Review>,
}
#[derive(Serialize, Clone)]
pub struct Review {
    pub ticket: String,
    pub account: String,
    pub file: File,
    pub until: u64,
}
fn item(provider: Provider, account: &str, v: &Value, inherited: bool) -> Option<File> {
    use Provider::*;
    let id = text(&v["id"])?.to_string();
    let name = text(&v["name"])?.to_string();
    if name.contains(['\\', '/']) && provider != Google {
        return None;
    }
    let (folder, shared, ordinary, rev, parent, modified) = match provider {
        OneDrive => {
            if !v["deleted"].is_null() || !v["remoteItem"].is_null() {
                return None;
            }
            let folder = v["folder"].is_object();
            let shared = inherited || !v["shared"].is_null();
            let plain =
                v["file"].is_object() && v["package"].is_null() && v["specialFolder"].is_null();
            (
                folder,
                shared,
                plain,
                text(&v["eTag"]),
                text(&v["parentReference"]["id"]),
                text(&v["lastModifiedDateTime"]),
            )
        }
        Google => {
            if v["trashed"] == true || !v["shortcutDetails"].is_null() {
                return None;
            }
            let mime = text(&v["mimeType"])?;
            let folder = mime == "application/vnd.google-apps.folder";
            let shared = inherited
                || v["shared"] == true
                || v["ownedByMe"] != true
                || !v["driveId"].is_null();
            let ordinary = v["capabilities"]["canTrash"] == true
                && v["trashed"] == false
                && mime != "application/vnd.google-apps.shortcut";
            (
                folder,
                shared,
                ordinary,
                text(&v["version"]),
                text(&v["parents"][0]),
                text(&v["modifiedTime"]),
            )
        }
        Dropbox => {
            let folder = match text(&v[".tag"])? {
                "file" => false,
                "folder" => true,
                _ => return None,
            };
            let shared = inherited
                || !v["sharing_info"].is_null()
                || !v["parent_shared_folder_id"].is_null()
                || !v["shared_folder_id"].is_null();
            let ordinary = v["is_downloadable"] != false
                && v["file_lock_info"].is_null()
                && v["symlink_info"].is_null();
            (
                folder,
                shared,
                ordinary,
                text(&v["rev"]),
                text(&v["path_lower"]),
                text(&v["server_modified"]),
            )
        }
        Gmail => return None,
    };
    let rev = rev.unwrap_or_default().to_owned();
    let parent = parent.unwrap_or_default().to_owned();
    let removable = !folder && !shared && ordinary && !rev.is_empty() && !parent.is_empty();
    Some(File {
        key: digest(&format!("{account}/{id}")),
        name,
        folder,
        shared,
        removable,
        size: if folder { None } else { number(&v["size"]) },
        modified: modified.map(String::from),
        url: text(&v["webUrl"]).unwrap_or_default().into(),
        id,
        rev,
        parent,
    })
}
struct Batch {
    values: Vec<Value>,
    next: Option<String>,
    partial: bool,
}
fn graph_page(url: &Url, next: &str) -> Result<String> {
    let parsed = Url::parse(next).map_err(|_| Error::Invalid)?;
    if parsed.origin() != url.origin()
        || parsed.path() != url.path()
        || parsed.fragment().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err(Error::Invalid);
    }
    let mut tokens = parsed.query_pairs().filter(|(k, _)| {
        k.eq_ignore_ascii_case("$skiptoken") || k.eq_ignore_ascii_case("skiptoken")
    });
    let token = tokens
        .next()
        .map(|(_, v)| v.into_owned())
        .filter(|v| !v.is_empty())
        .ok_or(Error::Invalid)?;
    if tokens.next().is_some() {
        return Err(Error::Invalid);
    }
    Ok(token)
}
fn page(client: &Client<'_>, folder: Option<&Folder>, cursor: Option<&str>) -> Result<Batch> {
    use Provider::*;
    let (mut value, list, next, partial) = match client.provider {
        OneDrive => {
            let mut r = if let Some(f) = folder {
                graph("GET", &["items", &f.id, "children"])?
            } else {
                graph("GET", &["root", "children"])?
            }
            .query(&[("$select", MS_FIELDS), ("$top", "150")]);
            if let Some(c) = cursor {
                r = r.query(&[("$skiptoken", c)])
            }
            let url = r.url.clone();
            let response = client.send(r)?;
            let next = text(&response["@odata.nextLink"])
                .map(|s| graph_page(&url, s))
                .transpose()?;
            (response, "value", next, false)
        }
        Google => {
            let dir = folder.map_or("root", |f| &f.id);
            if !dir
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
            {
                return Err(Error::Invalid);
            }
            let mut r = google("GET", &["files"])?.query(&[
                ("q", &format!("'{dir}' in parents and trashed = false")),
                (
                    "fields",
                    &format!("nextPageToken,incompleteSearch,files({GOOGLE_FIELDS})"),
                ),
                ("spaces", "drive"),
                ("pageSize", "150"),
            ]);
            if let Some(c) = cursor {
                r = r.query(&[("pageToken", c)])
            }
            let response = client.send(r)?;
            let next = text(&response["nextPageToken"]).map(String::from);
            let partial = response["incompleteSearch"] == true;
            (response, "files", next, partial)
        }
        Dropbox => {
            let response = if let Some(c) = cursor {
                client.dropbox(&["files", "list_folder", "continue"], json!({"cursor":c}))?
            } else {
                client.dropbox(&["files","list_folder"],json!({"path":folder.map_or("",|f|f.id.as_str()),"recursive":false,"include_deleted":false,"limit":150}))?
            };
            let next = if response["has_more"].as_bool().ok_or(Error::Invalid)? {
                Some(required(&response["cursor"])?.to_string())
            } else {
                None
            };
            (response, "entries", next, false)
        }
        Gmail => return Err(Error::Invalid),
    };
    let Value::Array(values) = value[list].take() else {
        return Err(Error::Invalid);
    };
    if values.len() > 10000 {
        return Err(Error::Limit);
    }
    Ok(Batch {
        values,
        next,
        partial,
    })
}
impl Inventory {
    fn folder(&self) -> &str {
        self.trail.last().map_or("", |f| &f.key)
    }
    fn read(
        &mut self,
        client: &Client<'_>,
        account: &str,
        folder: &str,
        more: bool,
    ) -> Result<Page> {
        let mut trail = self.trail.clone();
        if more {
            if self.folder() != folder || self.cursor.is_none() {
                return Err(Error::Changed);
            }
        } else if folder.is_empty() {
            trail.clear()
        } else if let Some(index) = trail.iter().position(|f| f.key == folder) {
            trail.truncate(index + 1)
        } else {
            let f = self
                .rows
                .get(folder)
                .filter(|r| r.folder)
                .ok_or(Error::Changed)?;
            if trail.len() >= 160 {
                return Err(Error::Limit);
            }
            trail.push(Folder {
                key: f.key.clone(),
                id: f.id.clone(),
                name: f.name.clone(),
                shared: f.shared,
            });
        }
        let batch = page(
            client,
            trail.last(),
            if more { self.cursor.as_deref() } else { None },
        )?;
        if more && batch.next.as_ref().is_some_and(|c| self.seen.contains(c)) {
            return Err(Error::Changed);
        }
        if more && self.rows.len() + batch.values.len() > 100000 {
            return Err(Error::Limit);
        }
        if !more {
            *self = Self {
                trail,
                ..Self::default()
            }
        }
        self.review = None;
        self.cursor = batch.next;
        self.partial |= batch.partial;
        if let Some(c) = &self.cursor {
            self.seen.insert(c.clone());
        }
        let mut files = vec![];
        for v in batch.values {
            let Some(row) = item(
                client.provider,
                account,
                &v,
                self.trail.last().is_some_and(|f| f.shared),
            ) else {
                self.skipped += 1;
                continue;
            };
            if self.rows.get(&row.key) != Some(&row) {
                self.rows.insert(row.key.clone(), row.clone());
                files.push(row);
            }
        }
        Ok(Page {
            account: account.to_string(),
            folder: folder.into(),
            trail: self
                .trail
                .iter()
                .map(|f| (f.key.clone(), f.name.clone()))
                .collect(),
            files,
            more: self.cursor.is_some(),
            checked: time(),
            count: self.rows.len(),
            skipped: self.skipped,
            partial: self.partial,
        })
    }
    fn review(&mut self, account: &str, key: &str) -> Result<Review> {
        self.review = None;
        let file = self
            .rows
            .get(key)
            .filter(|r| r.removable)
            .ok_or(Error::Forbidden)?;
        let ticket = Review {
            account: account.into(),
            ticket: auth::nonce()?,
            file: file.clone(),
            until: time() + 300_000,
        };
        self.review = Some(ticket.clone());
        Ok(ticket)
    }
    fn take(&mut self, account: &str, ticket: &str) -> Result<File> {
        let request = self.review.take().ok_or(Error::Changed)?;
        if request.account != account
            || request.ticket != ticket
            || request.until <= time()
            || self.rows.get(&request.file.key) != Some(&request.file)
        {
            return Err(Error::Changed);
        }
        Ok(request.file)
    }
}
fn verify(client: &Client<'_>, account: &str, review: &File) -> Result<()> {
    use Provider::*;
    let v = match client.provider {
        OneDrive => {
            client.send(graph("GET", &["items", &review.id])?.query(&[("$select", MS_FIELDS)]))?
        }
        Google => client
            .send(google("GET", &["files", &review.id])?.query(&[("fields", GOOGLE_FIELDS)]))?,
        Dropbox => client.dropbox(
            &["files", "get_metadata"],
            json!({"path":review.id,"include_deleted":false}),
        )?,
        Gmail => return Err(Error::Invalid),
    };
    if item(client.provider, account, &v, false).as_ref() != Some(review) || !review.removable {
        return Err(Error::Changed);
    }
    Ok(())
}
fn trash(client: &Client<'_>, account: &str, review: &File) -> Result<()> {
    use Provider::*;
    verify(client, account, review)?;
    let result = match client.provider {
        OneDrive => client.send(graph("DELETE", &["items", &review.id])?.revision(&review.rev)?),
        Google => client.send(
            google("PATCH", &["files", &review.id])?
                .query(&[("fields", "id,trashed")])
                .json(json!({"trashed":true})),
        ),
        Dropbox => client.dropbox(
            &["files", "delete_v2"],
            json!({"path":review.id,"parent_rev":review.rev}),
        ),
        Gmail => return Err(Error::Invalid),
    };
    match result {
        Ok(v)
            if match client.provider {
                OneDrive => v.is_null(),
                Google => v["id"] == review.id && v["trashed"] == true,
                Dropbox => v["metadata"]["id"] == review.id && v["metadata"][".tag"] == "file",
                Gmail => false,
            } =>
        {
            Ok(())
        }
        Err(
            e @ (Error::Changed
            | Error::Account
            | Error::Forbidden
            | Error::Quota
            | Error::Cancelled
            | Error::Expired),
        ) => Err(e),
        _ => Err(Error::Unconfirmed),
    }
}
impl Registry {
    pub fn correlate(
        &self,
        account: &str,
        key: &str,
        items: &[crate::Item],
        rules: &crate::protection::Rules,
    ) -> Result<Option<String>> {
        let s = self.get(account)?;
        if s.profile.provider != Provider::OneDrive {
            return Ok(None);
        }
        let list = s.drive.try_lock().map_err(|_| Error::Busy)?;
        let file = list
            .rows
            .get(key)
            .filter(|f| !f.folder && !f.shared)
            .ok_or(Error::Changed)?;
        if file.url.is_empty() {
            return Ok(None);
        }
        let status = crate::cloud::correlation::find(
            items, rules, &file.name, &file.id, &file.url, file.size,
        );
        s.check()?;
        Ok(status)
    }
    pub fn files(&self, account: &str, folder: &str, more: bool) -> Result<Page> {
        let s = self.get(account)?;
        if s.profile.provider == Provider::Gmail {
            return Err(Error::Invalid);
        }
        let api = Network::start()?;
        let client = s.api(&api)?;
        let mut list = s.drive.try_lock().map_err(|_| Error::Busy)?;
        let result = list.read(&client, account, folder, more);
        if matches!(result, Err(Error::Expired | Error::Forbidden)) {
            *list = Inventory::default();
            s.closed.store(true, std::sync::atomic::Ordering::Release);
        }
        result.and_then(|v| s.check().map(|_| v))
    }
    pub fn drive_review(&self, account: &str, key: &str) -> Result<Review> {
        let s = self.get(account)?;
        let mut list = s.drive.try_lock().map_err(|_| Error::Busy)?;
        list.review(account, key)
    }
    pub fn drive_trash(&self, account: &str, ticket: &str, job: &str) -> Result<()> {
        let s = self.get(account)?;
        let mut list = s.drive.try_lock().map_err(|_| Error::Busy)?;
        let review = list.take(account, ticket)?;
        let api = Network::start()?;
        verify(&s.api(&api)?, account, &review)?;
        let access = self.consent(&s, Grant::Write, &api, job)?;
        let client = Client {
            provider: s.profile.provider,
            token: &access.token,
            api: &api,
            stop: &s.closed,
        };
        let result = trash(&client, account, &review);
        if matches!(result, Ok(()) | Err(Error::Unconfirmed | Error::Changed)) {
            list.rows.remove(&review.key);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::online::http::{Body, Request, Transport};
    use std::sync::{atomic::AtomicBool, Mutex};
    type Call = (String, String, Option<Value>, Option<String>);
    struct Stub(Mutex<Vec<Result<Value>>>, Mutex<Vec<Call>>);
    impl Stub {
        fn with(v: Vec<Result<Value>>) -> Self {
            Self(Mutex::new(v.into_iter().rev().collect()), Mutex::default())
        }
        fn client(&self, provider: Provider) -> Client<'_> {
            static STOP: AtomicBool = AtomicBool::new(false);
            Client {
                provider,
                token: "fixture",
                api: self,
                stop: &STOP,
            }
        }
    }
    impl Transport for Stub {
        fn send(&self, r: Request, token: Option<&str>) -> Result<Value> {
            assert_eq!(token, Some("fixture"));
            self.1.lock().unwrap().push((
                r.method.to_string(),
                r.url.to_string(),
                if let Body::Json(v) = r.body {
                    Some(v)
                } else {
                    None
                },
                r.revision,
            ));
            self.0.lock().unwrap().pop().unwrap()
        }
    }
    fn dp() -> Value {
        json!({".tag":"file","name":"video","id":"id:video","path_lower":"/video","rev":"rev.1","size":777})
    }
    fn g() -> Value {
        json!({"name":"doc","mimeType":"text/plain","parents":["root"],"version":"5","id":"document","trashed":false,"ownedByMe":true,"capabilities":{"canTrash":true}})
    }
    fn ms() -> Value {
        json!({"name":"video","id":"ident","eTag":"revision","parentReference":{"id":"root"},"file":{},"size":551})
    }
    #[test]
    fn dropbox_reconciles_pages_and_rejects_foreign_or_reused_tickets() {
        let stub = Stub::with(vec![
            Ok(json!({"entries":[dp()],"has_more":true,"cursor":"cursor-1"})),
            Ok(
                json!({"entries":[dp(),{".tag":"folder","name":"A","id":"id:folder"}],"has_more":false}),
            ),
        ]);
        let client = stub.client(Provider::Dropbox);
        let mut view = Inventory::default();
        let first = view.read(&client, "acc", "", false).unwrap();
        assert_eq!(first.count, 1);
        assert!(first.more);
        assert!(matches!(
            view.read(&client, "acc", "wrong", true),
            Err(Error::Changed)
        ));
        let last = view.read(&client, "acc", "", true).unwrap();
        assert_eq!(last.count, 2);
        assert_eq!(last.files.len(), 1);
        assert!(!last.more);
        assert!(view.review("acc", &last.files[0].key).is_err());
        let a = view.review("acc", &first.files[0].key).unwrap();
        assert!(view.take("other", &a.ticket).is_err());
        assert!(view.take("acc", &a.ticket).is_err());
        let b = view.review("acc", &first.files[0].key).unwrap();
        assert!(view.take("acc", &b.ticket).is_ok());
        assert!(view.take("acc", &b.ticket).is_err());
        let calls = stub.1.lock().unwrap();
        assert_eq!(calls[1].2.as_ref().unwrap()["cursor"], "cursor-1");
        assert!(!serde_json::to_string(&first).unwrap().contains("rev.1"))
    }
    #[test]
    fn exact_revision_before_remote_action_and_unknown_results_stay_unknown() {
        for (provider, file) in [
            (Provider::Dropbox, dp()),
            (Provider::Google, g()),
            (Provider::OneDrive, ms()),
        ] {
            let row = item(provider, "a", &file, false).unwrap();
            assert_ne!(row.key, item(provider, "b", &file, false).unwrap().key);
            assert!(!item(provider, "a", &file, true).unwrap().removable);
            let mut moved = file.clone();
            moved["name"] = json!("changed");
            let stub = Stub::with(vec![Ok(moved)]);
            assert_eq!(
                trash(&stub.client(provider), "a", &row),
                Err(Error::Changed)
            );
            assert_eq!(stub.1.lock().unwrap().len(), 1);
            let stub = Stub::with(vec![Ok(file.clone()), Err(Error::Network)]);
            assert_eq!(
                trash(&stub.client(provider), "a", &row),
                Err(Error::Unconfirmed)
            );
            let calls = stub.1.lock().unwrap();
            match provider {
                Provider::Google => {
                    assert_eq!(calls[1].0, "PATCH");
                    assert_eq!(calls[1].2, Some(json!({"trashed":true})))
                }
                Provider::OneDrive => assert_eq!(calls[1].3.as_deref(), Some("revision")),
                Provider::Dropbox => {
                    assert_eq!(calls[1].2.as_ref().unwrap()["parent_rev"], "rev.1")
                }
                _ => unreachable!(),
            }
        }
    }
    #[test]
    fn no_bearer_forwarding_from_malicious_pagination_or_mixed_sessions() {
        let root = super::graph("GET", &["root", "children"]).unwrap().url;
        assert!(graph_page(&root, "https://other.invalid/?skiptoken=abc").is_err());
        let stub = Stub::with(vec![
            Ok(json!({"files":[g()],"nextPageToken":"a"})),
            Ok(json!({"files":[g()],"nextPageToken":"a"})),
        ]);
        let c = stub.client(Provider::Google);
        let mut v = Inventory::default();
        assert!(v.read(&c, "a", "", false).is_ok());
        assert!(matches!(v.read(&c, "a", "", true), Err(Error::Changed)));
        let stub = Stub::with(vec![Ok(
            json!({"id":"drive","name":"test","quota":{"total":400,"used":100}}),
        )]);
        let p = super::super::identify(&stub.client(Provider::OneDrive), 5000).unwrap();
        assert_eq!((p.used, p.total), (Some(100), Some(400)));
    }
}
