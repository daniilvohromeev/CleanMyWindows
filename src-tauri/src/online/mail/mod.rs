mod content;
use super::{
    auth, digest, gmail, number, required, text, time, Client, Error, Grant, Network, Provider,
    Registry, Result, Session,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use std::sync::{atomic::Ordering, Arc};
const BATCH: usize = 16;
const LIMIT: usize = 20_000;

#[derive(Clone, Serialize, Debug)]
pub struct Message {
    pub key: String,
    pub subject: String,
    pub sender: String,
    pub address: String,
    pub labels: Vec<String>,
    pub date: Option<u64>,
    pub size: Option<u64>,
    pub attachment: Option<u64>,
    pub automated: bool,
    pub bulk: bool,
    pub subscription: bool,
    pub unsubscribe: bool,
    pub verified: bool,
    #[serde(skip)]
    id: String,
    #[serde(skip)]
    thread: String,
    #[serde(skip)]
    stamp: String,
}
impl Message {
    fn has(&self, label: &str) -> bool {
        self.labels.iter().any(|k| k == label)
    }
    fn allowed(&self, action: Action) -> bool {
        if !self.verified
            || self.has("DRAFT")
            || self.has("TRASH")
            || self.has("STARRED")
            || self.has("IMPORTANT")
            || self.has("SENT")
        {
            return false;
        }
        match action {
            Action::Archive => self.has("INBOX") && !self.has("SPAM"),
            Action::Trash => !self.has("SPAM"),
            Action::Spam => self.has("SPAM") && !self.has("INBOX"),
        }
    }
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Archive,
    Trash,
    Spam,
}
#[derive(Serialize, Clone)]
pub struct Review {
    pub ticket: String,
    pub action: Action,
    pub keys: Vec<String>,
    pub until: u64,
}
#[derive(Serialize, Debug)]
pub struct Page {
    pub account: String,
    pub total: Option<u64>,
    pub count: usize,
    pub skipped: usize,
    pub more: bool,
    pub items: Vec<Message>,
    pub stopped: bool,
    pub checked: u64,
}
#[derive(Serialize, Debug)]
pub struct Preview {
    pub body: String,
    pub truncated: bool,
}
#[derive(Default)]
pub(super) struct Inbox {
    messages: BTreeMap<String, Message>,
    cursor: Option<String>,
    waiting: Vec<String>,
    seen: HashSet<String>,
    total: Option<u64>,
    skipped: usize,
    review: Option<Review>,
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
}
fn sender(raw: &str) -> (String, String) {
    let combined = raw.trim();
    let (label, address) = if let Some((visible, rest)) = combined.rsplit_once('<') {
        (
            visible.trim().trim_matches('"'),
            rest.trim_end_matches('>').trim(),
        )
    } else {
        ("", combined)
    };
    let valid = address.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty() && domain.contains('.') && !domain.contains('@')
    }) && address.len() <= 320
        && !address.contains(['<', '>', ',', ';', '\r', '\n', ' '])
        && address.is_ascii();
    (
        content::subject(label),
        if valid {
            address.to_ascii_lowercase()
        } else {
            String::new()
        },
    )
}
fn parse(account: &str, v: &Value) -> Result<Message> {
    let id = required(&v["id"])?;
    if !valid_id(id) {
        return Err(Error::Invalid);
    }
    let headers = v["payload"]["headers"].as_array();
    let header = |key: &str| {
        let mut values = headers
            .into_iter()
            .flatten()
            .filter(|h| {
                h["name"]
                    .as_str()
                    .is_some_and(|k| k.eq_ignore_ascii_case(key))
            })
            .filter_map(|h| h["value"].as_str());
        let Some(value) = values.next() else {
            return "";
        };
        if values.next().is_some() || value.len() > 16384 {
            ""
        } else {
            value.trim()
        }
    };
    let (name, address) = sender(header("From"));
    let thread = text(&v["threadId"])
        .filter(|s| valid_id(s))
        .unwrap_or_default();
    let mut labels: Vec<String> = v["labelIds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|s| s.as_str())
        .filter(|s| {
            matches!(
                *s,
                "DRAFT"
                    | "SENT"
                    | "TRASH"
                    | "SPAM"
                    | "INBOX"
                    | "UNREAD"
                    | "IMPORTANT"
                    | "STARRED"
                    | "CATEGORY_PROMOTIONS"
                    | "CATEGORY_UPDATES"
                    | "CATEGORY_SOCIAL"
                    | "CATEGORY_FORUMS"
                    | "CATEGORY_PERSONAL"
            )
        })
        .map(String::from)
        .collect();
    labels.sort();
    labels.dedup();
    let title = content::subject(header("Subject"));
    let received = number(&v["internalDate"])
        .filter(|&n| n > 0 && n <= time() + 86400000)
        .or_else(|| {
            chrono::DateTime::parse_from_rfc2822(header("Date"))
                .ok()
                .and_then(|d| u64::try_from(d.timestamp_millis()).ok())
                .filter(|&n| n > 0 && n <= time() + 86400000)
        });
    let local = address
        .split('@')
        .next()
        .unwrap_or("")
        .replace(['-', '_', '.', '+'], "");
    let automated = matches!(
        local.as_str(),
        "noreply" | "donotreply" | "notifications" | "mailerdaemon"
    ) || matches!(
        header("Auto-Submitted").to_ascii_lowercase().as_str(),
        "auto-generated" | "auto-replied"
    );
    let bulk = matches!(
        header("Precedence").to_ascii_lowercase().as_str(),
        "bulk" | "list"
    );
    let unsubscribe =
        !address.is_empty() && !thread.is_empty() && !header("List-Unsubscribe").is_empty();
    let subscription = unsubscribe || !header("List-Id").is_empty() || bulk;
    let stamp = digest(
        &json!([
            id,
            thread,
            v["historyId"],
            labels,
            address,
            title,
            received,
            unsubscribe
        ])
        .to_string(),
    );
    Ok(Message {
        key: digest(&format!("{account}/{id}")),
        id: id.into(),
        thread: thread.into(),
        stamp,
        verified: v["labelIds"].is_array() && text(&v["historyId"]).is_some(),
        subject: title,
        sender: name,
        address,
        labels,
        date: received,
        size: number(&v["sizeEstimate"]),
        attachment: None,
        automated,
        bulk,
        subscription,
        unsubscribe,
    })
}
fn lookup(client: &Client<'_>, account: &str, id: &str) -> Result<Message> {
    let mut r = gmail("GET", &["messages", id])?.query(&[
        ("format", "metadata"),
        (
            "fields",
            "id,threadId,labelIds,historyId,sizeEstimate,internalDate,payload/headers",
        ),
    ]);
    for h in [
        "From",
        "Date",
        "Subject",
        "List-Unsubscribe",
        "List-Id",
        "Auto-Submitted",
        "Precedence",
    ] {
        r = r.query(&[("metadataHeaders", h)]);
    }
    let row = parse(account, &client.send(r)?)?;
    if row.id != id {
        return Err(Error::Changed);
    }
    Ok(row)
}
fn full(client: &Client<'_>, msg: &Message, body: bool) -> Result<Value> {
    let value = client.send(
        gmail("GET", &["messages", &msg.id])?
            .query(&[("format", "full"), ("fields", &content::fields(body))]),
    )?;
    if value["id"] != msg.id {
        return Err(Error::Changed);
    }
    Ok(value)
}
impl Inbox {
    fn read(&mut self, client: &Client<'_>, account: &str, more: bool) -> Result<Page> {
        if !more {
            *self = Self::default()
        }
        self.review = None;
        if self.messages.len() >= LIMIT {
            return Err(Error::Limit);
        }
        if self.waiting.is_empty() {
            if more && self.cursor.is_none() {
                return Err(Error::Changed);
            }
            let mut r = gmail("GET", &["messages"])?.query(&[
                ("includeSpamTrash", "true"),
                ("maxResults", "16"),
                ("fields", "messages/id,nextPageToken,resultSizeEstimate"),
            ]);
            if let Some(after) = &self.cursor {
                r = r.query(&[("pageToken", after)])
            }
            let page = client.send(r)?;
            let next = text(&page["nextPageToken"]).map(String::from);
            if next.as_ref().is_some_and(|c| !self.seen.insert(c.clone())) {
                return Err(Error::Changed);
            }
            self.cursor = next;
            self.total = number(&page["resultSizeEstimate"]).or(self.total);
            let incoming = page["messages"]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default();
            if incoming.len() > BATCH {
                return Err(Error::Limit);
            }
            for v in incoming.iter().rev() {
                if let Some(id) = text(&v["id"]).filter(|s| valid_id(s)) {
                    self.waiting.push(id.into())
                } else {
                    self.skipped += 1
                }
            }
        }
        let mut items = vec![];
        let mut stopped = false;
        while let Some(id) = self.waiting.last().cloned() {
            if client.stop.load(Ordering::Acquire) {
                stopped = true;
                break;
            }
            if self
                .messages
                .contains_key(&digest(&format!("{account}/{id}")))
            {
                self.waiting.pop();
                continue;
            }
            match lookup(client, account, &id) {
                Ok(m) => {
                    self.messages.insert(m.key.clone(), m.clone());
                    items.push(m);
                }
                Err(Error::Changed | Error::Invalid) => self.skipped += 1,
                Err(Error::Cancelled) => {
                    stopped = true;
                    break;
                }
                Err(e) => {
                    // Return already loaded rows and keep the failed ID for a
                    // deliberate retry. Access errors invalidate the whole view.
                    if items.is_empty() || matches!(e, Error::Expired | Error::Forbidden) {
                        return Err(e);
                    }
                    stopped = true;
                    break;
                }
            }
            self.waiting.pop();
            if self.messages.len() >= LIMIT {
                break;
            }
        }
        Ok(Page {
            account: account.into(),
            total: self.total,
            count: self.messages.len(),
            skipped: self.skipped,
            more: self.cursor.is_some() || !self.waiting.is_empty(),
            items,
            stopped,
            checked: time(),
        })
    }
    fn selected(&self, keys: &[String]) -> Result<Vec<Message>> {
        if keys.is_empty()
            || keys.len() > 100
            || keys.iter().collect::<HashSet<_>>().len() != keys.len()
        {
            return Err(Error::Invalid);
        }
        keys.iter()
            .map(|k| self.messages.get(k).cloned().ok_or(Error::Changed))
            .collect()
    }
    fn review(&mut self, keys: Vec<String>, action: Action) -> Result<Review> {
        self.review = None;
        if self.selected(&keys)?.iter().any(|m| !m.allowed(action)) {
            return Err(Error::Forbidden);
        }
        let review = Review {
            keys,
            action,
            ticket: auth::nonce()?,
            until: time() + 300_000,
        };
        self.review = Some(review.clone());
        Ok(review)
    }
    fn take(&mut self, ticket: &str) -> Result<(Vec<Message>, Action)> {
        let request = self.review.take().ok_or(Error::Changed)?;
        if request.ticket != ticket || request.until <= time() {
            return Err(Error::Changed);
        }
        Ok((self.selected(&request.keys)?, request.action))
    }
}
#[derive(Serialize, Debug)]
pub struct Outcome {
    pub key: String,
    pub updated: Option<Message>,
    pub error: Option<Error>,
}
#[derive(Serialize, Debug)]
pub struct Attachment {
    pub name: String,
    pub bytes: Option<u64>,
}
#[derive(Serialize, Debug)]
pub struct Sizes {
    pub files: Vec<Attachment>,
    pub key: String,
    pub bytes: Option<u64>,
    pub size: Option<u64>,
    pub error: Option<Error>,
}
fn change(client: &Client<'_>, account: &str, msg: &Message, action: Action) -> Result<Message> {
    if !msg.allowed(action) {
        return Err(Error::Forbidden);
    }
    let current = lookup(client, account, &msg.id)?;
    if current.stamp != msg.stamp || !current.allowed(action) {
        return Err(Error::Changed);
    }
    let req = match action {
        Action::Archive => gmail("POST", &["messages", &msg.id, "modify"])?
            .json(json!({"removeLabelIds":["INBOX"]})),
        Action::Trash | Action::Spam => gmail("POST", &["messages", &msg.id, "trash"])?,
    }
    .query(&[("fields", "id,labelIds")]);
    match client.send(req) {
        Err(Error::Cancelled) => return Err(Error::Cancelled),
        Err(Error::Forbidden | Error::Expired) => return Err(Error::Forbidden),
        Err(Error::Quota) => return Err(Error::Quota),
        Ok(response) if response["id"] == msg.id => (),
        _ => return Err(Error::Unconfirmed),
    }
    let fresh = lookup(client, account, &msg.id).map_err(|_| Error::Unconfirmed)?;
    let confirmed = match action {
        Action::Archive => {
            !fresh.has("INBOX") && !fresh.has("TRASH") && !fresh.has("DRAFT") && !fresh.has("SPAM")
        }
        Action::Trash | Action::Spam => fresh.has("TRASH"),
    };
    if confirmed {
        Ok(fresh)
    } else {
        Err(Error::Unconfirmed)
    }
}
fn gmail_link(message: &Message, address: &str) -> Result<url::Url> {
    if !message.unsubscribe
        || message.has("SPAM")
        || message.has("TRASH")
        || message.has("DRAFT")
        || !valid_id(&message.thread)
    {
        return Err(Error::Unsupported);
    }
    // Never open a sender-supplied link, submit a sender form or send an
    // email. Gmail presents its own subscription controls in the user agent.
    let mut url = url::Url::parse("https://mail.google.com/mail/").map_err(|_| Error::Invalid)?;
    url.query_pairs_mut().append_pair("authuser", address);
    url.set_fragment(Some(&format!("all/{}", message.thread)));
    Ok(url)
}
impl Registry {
    fn mailbox(&self, account: &str) -> Result<Arc<Session>> {
        let session = self.get(account)?;
        if session.profile.provider != Provider::Gmail {
            return Err(Error::Account);
        }
        Ok(session)
    }
    pub fn mail_read(&self, account: &str, job: &str, more: bool) -> Result<Page> {
        let s = self.mailbox(account)?;
        let lease = self.begin(job, Some(account))?;
        let network = Network::start()?;
        let mut client = s.api(&network)?;
        client.stop = &lease.stop;
        let mut inbox = s.inbox.try_lock().map_err(|_| Error::Busy)?;
        let page = inbox.read(&client, account, more);
        if matches!(page, Err(Error::Forbidden | Error::Expired)) {
            *inbox = Inbox::default();
            s.closed.store(true, Ordering::Release);
        }
        page.and_then(|v| s.check().map(|_| v))
    }
    pub fn mail_sizes(&self, account: &str, keys: Vec<String>, job: &str) -> Result<Vec<Sizes>> {
        let s = self.mailbox(account)?;
        let mut inbox = s.inbox.try_lock().map_err(|_| Error::Busy)?;
        let rows = inbox.selected(&keys)?;
        let api = Network::start()?;
        let access = self.consent(&s, Grant::Body, &api, job)?;
        let lease = self.begin(job, Some(account))?;
        let client = Client {
            provider: Provider::Gmail,
            token: &access.token,
            api: &api,
            stop: &lease.stop,
        };
        let mut results = vec![];
        let mut stop = None;
        for row in rows {
            let response = if let Some(e) = stop {
                Err(e)
            } else {
                s.check().and_then(|_| full(&client, &row, false))
            };
            let mut result = Sizes {
                files: Vec::new(),
                key: row.key.clone(),
                bytes: None,
                size: None,
                error: None,
            };
            match response {
                Ok(data) => {
                    let bytes = content::measure(&data["payload"]);
                    let size = number(&data["sizeEstimate"]);
                    result.files = content::attachments(&data["payload"]);
                    result.bytes = bytes;
                    result.size = size;
                    if let Some(entry) = inbox.messages.get_mut(&row.key) {
                        entry.attachment = bytes;
                        entry.size = size.or(entry.size)
                    }
                }
                Err(e) => {
                    result.error = Some(e);
                    if matches!(
                        e,
                        Error::Cancelled
                            | Error::Quota
                            | Error::Expired
                            | Error::Network
                            | Error::Forbidden
                    ) {
                        stop = Some(e)
                    }
                }
            }
            results.push(result)
        }
        s.check()?;
        Ok(results)
    }
    pub fn mail_preview(&self, account: &str, key: &str, job: &str) -> Result<Preview> {
        let s = self.mailbox(account)?;
        let row = s
            .inbox
            .try_lock()
            .map_err(|_| Error::Busy)?
            .messages
            .get(key)
            .cloned()
            .ok_or(Error::Changed)?;
        let api = Network::start()?;
        let access = self.consent(&s, Grant::Body, &api, job)?;
        let client = Client {
            provider: Provider::Gmail,
            token: &access.token,
            api: &api,
            stop: &s.closed,
        };
        let data = full(&client, &row, true)?;
        s.check()?;
        content::preview(&data["payload"])
    }
    pub fn mail_review(&self, account: &str, keys: Vec<String>, action: Action) -> Result<Review> {
        let s = self.mailbox(account)?;
        let mut inbox = s.inbox.try_lock().map_err(|_| Error::Busy)?;
        inbox.review(keys, action)
    }
    pub fn mail_apply(&self, account: &str, ticket: &str, job: &str) -> Result<Vec<Outcome>> {
        let s = self.mailbox(account)?;
        let mut inbox = s.inbox.try_lock().map_err(|_| Error::Busy)?;
        let (rows, action) = inbox.take(ticket)?;
        let api = Network::start()?;
        let access = self.consent(&s, Grant::Write, &api, job)?;
        let lease = self.begin(job, Some(account))?;
        let client = Client {
            provider: Provider::Gmail,
            token: &access.token,
            api: &api,
            stop: &lease.stop,
        };
        let mut results = vec![];
        let mut stop = None;
        for row in rows {
            let result = if let Some(e) = stop {
                Err(e)
            } else {
                s.check()
                    .and_then(|_| change(&client, account, &row, action))
            };
            if let Err(
                e @ (Error::Cancelled
                | Error::Network
                | Error::Expired
                | Error::Forbidden
                | Error::Quota
                | Error::Unconfirmed),
            ) = &result
            {
                stop = Some(if *e == Error::Unconfirmed {
                    Error::Cancelled
                } else {
                    *e
                });
            }
            if result.is_ok() || matches!(result, Err(Error::Changed | Error::Unconfirmed)) {
                inbox.messages.remove(&row.key);
            }
            let updated = result.as_ref().ok().cloned().map(|mut message| {
                message.attachment = row.attachment;
                message
            });
            if let Some(item) = &updated {
                inbox.messages.insert(item.key.clone(), item.clone());
            }
            results.push(Outcome {
                key: row.key,
                updated,
                error: result.err(),
            });
        }
        Ok(results)
    }
    pub fn mail_subscriptions(&self, account: &str, key: &str) -> Result<()> {
        let s = self.mailbox(account)?;
        let row = s
            .inbox
            .try_lock()
            .map_err(|_| Error::Busy)?
            .messages
            .get(key)
            .cloned()
            .ok_or(Error::Changed)?;
        let remote = lookup(&s.api(&Network::start()?)?, account, &row.id)?;
        if row.stamp != remote.stamp {
            return Err(Error::Changed);
        }
        s.check()?;
        auth::browser(gmail_link(&remote, &s.profile.label)?.as_str())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::online::http::{Body, Request, Transport};
    use std::sync::{atomic::AtomicBool, Mutex};
    fn message(id: &str, labels: &[&str]) -> Value {
        json!({"id":id,"threadId":"g1","historyId":"55","internalDate":"1714000000000","sizeEstimate":4100,"labelIds":labels,"payload":{"headers":[
           {"name":"From","value":"Studio <hello@studio.test>"},
           {"name":"List-Unsubscribe","value":"<https://irrelevant.invalid/user-123>"},
           {"name":"Subject","value":"Account updates"}
        ]}})
    }
    struct Stub {
        data: Mutex<Vec<Result<Value>>>,
        posts: Mutex<Vec<String>>,
        urls: Mutex<Vec<String>>,
    }
    impl Stub {
        fn with(values: Vec<Result<Value>>) -> Self {
            Self {
                data: Mutex::new(values.into_iter().rev().collect()),
                posts: Mutex::default(),
                urls: Mutex::default(),
            }
        }
        fn client(&self) -> Client<'_> {
            static STOP: AtomicBool = AtomicBool::new(false);
            Client {
                provider: Provider::Gmail,
                token: "fixture",
                api: self,
                stop: &STOP,
            }
        }
    }
    impl Transport for Stub {
        fn send(&self, r: Request, _: Option<&str>) -> Result<Value> {
            if r.method == "POST" {
                let body = if let Body::Json(v) = r.body {
                    v.to_string()
                } else {
                    String::new()
                };
                self.posts
                    .lock()
                    .unwrap()
                    .push(format!("{}{}", r.url.path(), body))
            }
            self.urls.lock().unwrap().push(r.url.to_string());
            self.data.lock().unwrap().pop().unwrap()
        }
    }
    #[test]
    fn header_only_pages_are_account_scoped_and_do_not_store_unsubscribe_targets() {
        let v = message("a", &["UNREAD", "CATEGORY_PROMOTIONS", "INBOX"]);
        let api = Stub::with(vec![
            Ok(
                json!({"messages":[{"id":"a"},{"id":"a"}],"resultSizeEstimate":3,"nextPageToken":"cursor"}),
            ),
            Ok(v.clone()),
            Ok(json!({"messages":[{"id":"a"},{"id":"b"},{"id":"c"}]})),
            Ok(message("b", &["DRAFT"])),
            Ok(message("c", &["TRASH", "SPAM"])),
        ]);
        let mut inbox = Inbox::default();
        let first = inbox.read(&api.client(), "1", false).unwrap();
        assert_eq!(first.count, 1);
        assert!(first.more);
        let row = first.items.first().unwrap();
        assert_eq!(row.address, "hello@studio.test");
        assert_ne!(parse("2", &v).unwrap().key, row.key);
        assert!(row.subscription && row.unsubscribe);
        assert!(!serde_json::to_string(&first)
            .unwrap()
            .contains("irrelevant"));
        let target = gmail_link(row, "example@example.test").unwrap();
        assert_eq!(target.host_str(), Some("mail.google.com"));
        assert!(!target.as_str().contains("irrelevant"));
        let second = inbox.read(&api.client(), "1", true).unwrap();
        assert_eq!(second.count, 3);
        let trashed = &second.items[1];
        assert!(trashed.has("TRASH"));
        for action in [Action::Archive, Action::Trash, Action::Spam] {
            assert!(inbox.review(vec![trashed.key.clone()], action).is_err());
        }
        assert!(!second.more);
        let draft = second.items.first().unwrap();
        assert!(inbox
            .review(vec![row.key.clone(), draft.key.clone()], Action::Trash)
            .is_err());
        assert!(inbox
            .review(vec![row.key.clone(), row.key.clone()], Action::Trash)
            .is_err());
        let approved = inbox
            .review(vec![row.key.clone()], Action::Archive)
            .unwrap();
        assert!(inbox.take(&approved.ticket).is_ok());
        assert!(inbox.take(&approved.ticket).is_err());
        assert!(api
            .urls
            .lock()
            .unwrap()
            .iter()
            .all(|u| !u.contains("format=full") && !u.contains("attachments")));
        assert!(api.posts.lock().unwrap().is_empty())
    }
    #[test]
    fn protected_and_changed_mail_is_not_mutated() {
        for flag in ["DRAFT", "IMPORTANT", "STARRED", "SENT", "TRASH"] {
            let row = parse("a", &message("r", &[flag, "INBOX"])).unwrap();
            for action in [Action::Trash, Action::Archive, Action::Spam] {
                assert!(!row.allowed(action));
            }
        }
        let spam = parse("a", &message("r", &["SPAM"])).unwrap();
        assert!(spam.allowed(Action::Spam));
        assert!(!spam.allowed(Action::Trash));
        assert!(gmail_link(&spam, "example").is_err());
        let row = parse("a", &message("r", &["INBOX"])).unwrap();
        assert!(!row.allowed(Action::Spam));
        let api = Stub::with(vec![Ok(message("r", &["STARRED", "INBOX"]))]);
        assert!(matches!(
            change(&api.client(), "a", &row, Action::Archive),
            Err(Error::Changed)
        ));
        assert!(api.posts.lock().unwrap().is_empty())
    }
    #[test]
    fn archive_only_removes_inbox_and_trash_needs_server_confirmation() {
        let v = message("r", &["INBOX"]);
        let row = parse("a", &v).unwrap();
        let api = Stub::with(vec![
            Ok(v.clone()),
            Ok(json!({"id":"r"})),
            Ok(message("r", &["UNREAD"])),
        ]);
        assert!(change(&api.client(), "a", &row, Action::Archive).is_ok());
        assert!(api.posts.lock().unwrap()[0].ends_with(r#"/modify{"removeLabelIds":["INBOX"]}"#));
        let api = Stub::with(vec![Ok(v), Ok(json!({"id":"r"})), Err(Error::Network)]);
        assert!(matches!(
            change(&api.client(), "a", &row, Action::Trash),
            Err(Error::Unconfirmed)
        ));
        assert!(api.posts.lock().unwrap()[0].ends_with("/trash"));
    }
}
