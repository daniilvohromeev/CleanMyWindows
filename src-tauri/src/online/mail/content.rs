use super::*;
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE, URL_SAFE_NO_PAD},
    Engine,
};
use html5ever::tokenizer::{BufferQueue, StartTag, Token, TokenSink, TokenSinkResult, Tokenizer};
use std::cell::{Cell, RefCell};
const TEXT_LIMIT: usize = 160_000;
pub(super) fn subject(raw: &str) -> String {
    // Common RFC 2047 UTF-8 encoded words. Keep unsupported text visible.
    let mut result = String::new();
    let mut encoded = false;
    for word in raw.split_whitespace() {
        let value = word
            .strip_prefix("=?")
            .and_then(|s| s.strip_suffix("?="))
            .and_then(|s| {
                let mut fields = s.splitn(3, '?');
                let charset = fields.next()?;
                if !charset.eq_ignore_ascii_case("utf-8")
                    && !charset.eq_ignore_ascii_case("us-ascii")
                {
                    return None;
                }
                let method = fields.next()?;
                let payload = fields.next()?;
                let bytes = if method.eq_ignore_ascii_case("b") {
                    STANDARD.decode(payload).ok()?
                } else if method.eq_ignore_ascii_case("q") {
                    let mut out = vec![];
                    let mut bytes = payload.bytes();
                    while let Some(b) = bytes.next() {
                        out.push(match b {
                            b'_' => b' ',
                            b'=' => {
                                ((bytes.next()? as char).to_digit(16)? * 16
                                    + (bytes.next()? as char).to_digit(16)?)
                                    as u8
                            }
                            _ => b,
                        })
                    }
                    out
                } else {
                    return None;
                };
                String::from_utf8(bytes).ok()
            });
        if !(result.is_empty() || encoded && value.is_some()) {
            result.push(' ')
        }
        result.push_str(value.as_deref().unwrap_or(word));
        encoded = value.is_some();
        if result.len() > 4096 {
            break;
        }
    }
    result
        .chars()
        .filter(|c| !c.is_control() && !matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
        .take(2048)
        .collect()
}
#[derive(Default)]
struct Plain {
    content: RefCell<String>,
    hidden: Cell<u32>,
}
impl TokenSink for &Plain {
    type Handle = ();
    fn process_token(&self, t: Token, _: u64) -> TokenSinkResult<()> {
        match t {
            Token::TagToken(tag) => {
                let name = tag.name.as_ref();
                if matches!(
                    name,
                    "style" | "script" | "head" | "svg" | "template" | "iframe" | "object"
                ) {
                    let depth = self.hidden.get();
                    self.hidden.set(if tag.kind == StartTag {
                        depth.saturating_add(1)
                    } else {
                        depth.saturating_sub(1)
                    });
                }
                if self.hidden.get() == 0
                    && matches!(name, "br" | "p" | "div" | "tr" | "li" | "h1" | "h2" | "h3")
                {
                    self.content.borrow_mut().push('\n')
                }
            }
            Token::CharacterTokens(data) if self.hidden.get() == 0 => {
                self.content.borrow_mut().push_str(&data)
            }
            _ => (),
        }
        TokenSinkResult::Continue
    }
}
fn plain(html: &str) -> String {
    let out = Plain::default();
    let input = BufferQueue::default();
    input.push_back(html.into());
    let tok = Tokenizer::new(&out, Default::default());
    let _ = tok.feed(&input);
    tok.end();
    out.content
        .take()
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}
// Partial responses deliberately omit body.data from attachment analysis.
// Never request the attachment endpoint or create a temporary file.
pub(super) fn fields(body: bool) -> String {
    let part = if body {
        "mimeType,filename,body(size,attachmentId,data)"
    } else {
        "mimeType,filename,body(size,attachmentId)"
    };
    let mut tree = part.to_string();
    for _ in 0..5 {
        tree = format!("{part},parts({tree})")
    }
    format!("id,labelIds,historyId,sizeEstimate,internalDate,payload({tree})")
}
// Display only. Names are returned with the requested size check, not
// persisted and never passed into a file API. The query contains no data.
pub(super) fn attachments(part: &Value) -> Vec<Attachment> {
    fn collect(part: &Value, result: &mut Vec<Attachment>) {
        if result.len() >= 100 {
            return;
        }
        if let Some(name) = text(&part["filename"]) {
            let clean: String = subject(name)
                .chars()
                .filter(|c| {
                    !c.is_control() && !matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
                })
                .take(240)
                .collect();
            result.push(Attachment {
                name: clean,
                bytes: number(&part["body"]["size"]),
            });
            return;
        }
        if let Some(parts) = part["parts"].as_array() {
            for p in parts {
                collect(p, result);
            }
        }
    }
    let mut result = Vec::new();
    collect(part, &mut result);
    result
}
pub(super) fn measure(part: &Value) -> Option<u64> {
    if text(&part["filename"]).is_some() {
        return number(&part["body"]["size"]);
    }
    let mime = text(&part["mimeType"])?;
    if let Some(parts) = part["parts"].as_array() {
        if parts.is_empty() && mime.starts_with("multipart/") {
            return None;
        }
        return parts
            .iter()
            .try_fold(0_u64, |sum, p| sum.checked_add(measure(p)?));
    }
    if mime.starts_with("multipart/") {
        return None;
    }
    Some(0)
}
fn body<'a>(part: &'a Value, mime: &str) -> Option<&'a str> {
    if text(&part["filename"]).is_some() || text(&part["body"]["attachmentId"]).is_some() {
        return None;
    }
    if part["mimeType"] == mime {
        return part["body"]["data"].as_str();
    }
    part["parts"].as_array()?.iter().find_map(|p| body(p, mime))
}
pub(super) fn preview(part: &Value) -> Result<Preview> {
    let (encoded, html) = if let Some(s) = body(part, "text/plain") {
        (s, false)
    } else {
        (body(part, "text/html").ok_or(Error::Unsupported)?, true)
    };
    if encoded.len() > 2 * 1024 * 1024 {
        return Err(Error::Limit);
    }
    let bytes = URL_SAFE_NO_PAD
        .decode(encoded)
        .or_else(|_| URL_SAFE.decode(encoded))
        .map_err(|_| Error::Invalid)?;
    let raw = String::from_utf8_lossy(&bytes);
    let text = if html { plain(&raw) } else { raw.to_string() };
    let body: String = text.chars().take(TEXT_LIMIT).collect();
    if body.trim().is_empty() {
        return Err(Error::Unsupported);
    }
    Ok(Preview {
        truncated: body.len() < text.len(),
        body,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn attachment_list_uses_metadata_only_and_never_exposes_tokens() {
        let payload = json!({"parts":[{"mimeType":"text/plain","body":{"data":"body-secret"}},{"filename":"invoice.pdf","body":{"size":221,"attachmentId":"remote-secret"}}]});
        let rows = attachments(&payload);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].name, "invoice.pdf");
        assert_eq!(rows[0].bytes, Some(221));
        assert!(!serde_json::to_string(&rows).unwrap().contains("secret"));
        assert!(!fields(false).contains(",data"));
    }
    #[test]
    fn text_preview_never_passes_markup_or_attachments_to_webview() {
        let html=URL_SAFE_NO_PAD.encode(b"<html><head><style>hidden</style></head><body><p>one &amp; two</p><img src='https://invalid.test/'><script>hidden</script></body></html>");
        let parts = json!({"mimeType":"multipart/mixed","parts":[{"mimeType":"text/plain","filename":"nested.txt","body":{"size":32,"attachmentId":"not-fetched"}},{"mimeType":"text/html","body":{"data":html}}]});
        assert_eq!(preview(&parts).unwrap().body, "one & two");
        assert_eq!(measure(&parts), Some(32));
        assert_eq!(measure(&json!({"mimeType":"text/plain"})), Some(0));
        assert_eq!(measure(&json!({"mimeType":"multipart/alternative"})), None);
        assert!(!fields(false).contains("data"));
        assert_eq!(subject("=?UTF-8?B?0KLQtdGB0YI=?="), "Тест");
        assert_eq!(subject("=?UTF-8?Q?One_Two=21?="), "One Two!");
    }
}
