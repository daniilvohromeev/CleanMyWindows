// Only use paths reconstructed from current scan IDs. Never open a file by
// invoking its registered application, evaluating markup or following links.
use crate::{matches_file, ordinary, stamp, valid, Item};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{
    codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage, ImageDecoder, ImageReader,
    Limits,
};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    io::{Cursor, Read},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

#[cfg(windows)]
mod windows;
const MAX_BYTES: u64 = 32 * 1024 * 1024;
const MAX_PIXELS: u64 = 24_000_000;
const LIMIT: usize = 8000;
const CHANGED: &str = "Файл изменился или недоступен";
const OVERSIZE: &str = "Слишком большое изображение для предпросмотра";
const INVALID: &str = "Изображение не удалось прочитать";

#[derive(Serialize, Default)]
pub struct Preview {
    pub size: u64,
    pub created: Option<u64>,
    pub accessed: Option<u64>,
    pub taken: Option<u64>,
    pub duration: Option<u64>,
    pub pages: Option<u32>,
    pub audio: Option<String>,
    pub modified: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub image: Option<String>,
    pub text: Option<String>,
    pub truncated: bool,
    pub message: Option<&'static str>,
}

pub(crate) fn cached_picture(path: &Path) -> Option<String> {
    if !raster(path) {
        return None;
    }
    #[cfg(windows)]
    {
        windows::cached_picture(path)
    }
    #[cfg(not(windows))]
    {
        None
    }
}
fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
}
fn codec(path: &Path) -> bool {
    matches!(
        extension(path).as_str(),
        "heic" | "heif" | "tif" | "tiff" | "avif" | "dng" | "cr2" | "nef" | "arw" | "rw2"
    )
}
fn raster(path: &Path) -> bool {
    if codec(path) {
        return true;
    }
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "png" | "jpeg" | "jpg" | "bmp" | "gif" | "webp"
            )
        })
}

fn open(path: &Path, size: u64, modified: u64) -> Result<fs::File, &'static str> {
    if !valid(path) {
        return Err(CHANGED);
    }
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        opts.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = opts.open(path).map_err(|_| CHANGED)?;
    let m = file.metadata().map_err(|_| CHANGED)?;
    if !ordinary(&m) || !m.is_file() || m.len() != size || stamp(&m) != Some(modified) {
        return Err(CHANGED);
    }
    Ok(file)
}

fn decode(path: &Path, size: u64, modified: u64) -> Result<DynamicImage, &'static str> {
    if size > MAX_BYTES {
        return Err(OVERSIZE);
    }
    let mut bytes = Vec::new();
    open(path, size, modified)?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| CHANGED)?;
    if bytes.len() as u64 != size {
        return Err(CHANGED);
    }
    if codec(path) {
        #[cfg(windows)]
        return windows::raster(&bytes).ok_or("Кодек изображения недоступен или файл повреждён");
        #[cfg(not(windows))]
        return Err(INVALID);
    }
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| INVALID)?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(16384);
    limits.max_image_height = Some(16384);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| INVALID)?;
    let (w, h) = decoder.dimensions();
    if w == 0
        || h == 0
        || u64::from(w) * u64::from(h) > MAX_PIXELS
        || decoder.total_bytes() > 128 * 1024 * 1024
    {
        return Err(OVERSIZE);
    }
    let orientation = decoder.orientation().ok();
    let mut img = DynamicImage::from_decoder(decoder).map_err(|_| INVALID)?;
    if let Some(o) = orientation {
        img.apply_orientation(o)
    }
    Ok(img)
}
pub fn preview(path: &Path, size: u64, modified: u64, thumb: bool) -> Result<Preview, String> {
    if !valid(path)
        || !fs::symlink_metadata(path)
            .is_ok_and(|m| m.is_file() && m.len() == size && stamp(&m) == Some(modified))
    {
        return Err(CHANGED.into());
    }
    let meta = fs::symlink_metadata(path).map_err(|_| CHANGED)?;
    let mut info = Preview {
        created: crate::timestamp(meta.created()),
        accessed: crate::timestamp(meta.accessed()),
        size,
        modified,
        ..Default::default()
    };
    let ext = extension(path);
    if ext == "pdf" {
        #[cfg(windows)]
        if size <= 64 * 1024 * 1024 {
            let mut b = Vec::new();
            open(path, size, modified)?
                .take(size + 1)
                .read_to_end(&mut b)
                .map_err(|_| CHANGED)?;
            if b.len() as u64 == size && b.starts_with(b"%PDF-") {
                windows::pdf(&b, thumb, &mut info);
            }
        }
    } else if matches!(ext.as_str(), "wav" | "mp3" | "m4a" | "aac" | "flac" | "ogg") {
        if !thumb {
            #[cfg(windows)]
            windows::properties(path, "audio", false, &mut info);
            if size <= 16 * 1024 * 1024 {
                let mut b = Vec::new();
                open(path, size, modified)?
                    .take(size + 1)
                    .read_to_end(&mut b)
                    .map_err(|_| CHANGED)?;
                let format = match ext.as_str() {
                    "mp3" => "mpeg",
                    "m4a" => "mp4",
                    s => s,
                };
                if b.len() as u64 == size {
                    info.audio = Some(format!("data:audio/{format};base64,{}", STANDARD.encode(b)))
                }
            }
        }
    } else if matches!(
        ext.as_str(),
        "mp4" | "m4v" | "mov" | "webm" | "mkv" | "avi" | "wmv" | "mpg"
    ) {
        #[cfg(windows)]
        windows::properties(path, "video", thumb, &mut info);
    } else if raster(path) {
        #[cfg(windows)]
        if !thumb {
            windows::properties(path, "photo", false, &mut info);
        }
        match decode(path, size, modified) {
            Ok(img) => {
                info.width = Some(img.width());
                info.height = Some(img.height());
                let (w, h) = if thumb { (240, 170) } else { (1460, 940) };
                let mut jpeg = Vec::new();
                let scaled = if img.width() <= w && img.height() <= h {
                    img
                } else {
                    img.resize(w, h, FilterType::Triangle)
                };
                JpegEncoder::new_with_quality(&mut jpeg, if thumb { 82 } else { 90 })
                    .encode_image(&scaled.to_rgb8())
                    .map_err(|_| INVALID)?;
                info.image = Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg)));
            }
            Err(reason) => info.message = Some(reason),
        }
    } else if !thumb
        && (path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|s| s.to_lowercase().contains(".log."))
            || path
                .extension()
                .and_then(|s| s.to_str())
                .is_some_and(|ext| {
                    matches!(
                        ext.to_ascii_lowercase().as_str(),
                        "md" | "txt"
                            | "csv"
                            | "log"
                            | "json"
                            | "srt"
                            | "xml"
                            | "rs"
                            | "ts"
                            | "py"
                            | "css"
                            | "yaml"
                            | "toml"
                            | "yml"
                    )
                }))
    {
        let mut bytes = Vec::new();
        open(path, size, modified)?
            .take(32768)
            .read_to_end(&mut bytes)
            .map_err(|_| CHANGED)?;
        info.truncated = size > bytes.len() as u64;
        if !bytes.contains(&0) {
            info.text = Some(String::from_utf8_lossy(&bytes).into_owned())
        }
    }
    if info.text.is_none() && info.audio.is_none() && info.image.is_none() && info.message.is_none()
    {
        info.message = Some("Для этого формата доступны только свойства")
    }
    Ok(info)
}

#[derive(Serialize, Clone)]
pub struct Image {
    pub id: String,
    pub width: u32,
    pub height: u32,
    pub sharpness: u32,
    #[serde(skip)]
    pub identity: (u64, u64),
}
#[derive(Serialize, Default)]
pub struct Comparison {
    pub groups: Vec<Vec<Image>>,
    pub formats: std::collections::BTreeMap<String, usize>,
    pub attempted: usize,
    pub remaining: usize,
    pub checked: usize,
    pub skipped: usize,
    pub limited: bool,
}
struct Signature {
    ratio: f64,
    edges: u64,
    pixels: Vec<u8>,
}
impl Signature {
    fn new(img: &DynamicImage) -> Self {
        let small = img.thumbnail_exact(9, 8);
        let y = small.to_luma8();
        let mut edges = 0u64;
        for row in y.as_raw().chunks(9) {
            for pair in row.windows(2) {
                edges = (edges << 1) | u64::from(pair[0] > pair[1].saturating_add(3));
            }
        }
        let pixels = img.thumbnail_exact(12, 12).to_rgb8().into_raw();
        Self {
            ratio: img.width() as f64 / img.height() as f64,
            edges,
            pixels,
        }
    }
    fn close(&self, other: &Self) -> bool {
        if (self.ratio / other.ratio - 1.0).abs() > 0.05
            || (self.edges ^ other.edges).count_ones() > 9
        {
            return false;
        }
        let mut delta = 0u32;
        let threshold = self.pixels.len() as u32 * 15;
        for (a, b) in self.pixels.iter().zip(&other.pixels) {
            delta += a.abs_diff(*b) as u32;
            if delta > threshold {
                return false;
            }
        }
        true
    }
}
// Measure contrast at common spatial scale. Resolution is a tie-breaker
// instead of a blanket preference for larger files.
fn sharpness(img: &DynamicImage) -> u32 {
    let gray = img
        .resize_exact(128, 128, FilterType::Triangle)
        .into_luma8();
    let data = gray.as_raw();
    let mut energy = 0u64;
    for y in 1..127 {
        for x in 1..127 {
            let n = y * 128 + x;
            let contrast = 4 * data[n] as i32
                - data[n - 1] as i32
                - data[n + 1] as i32
                - data[n - 128] as i32
                - data[n + 128] as i32;
            energy += u64::from(contrast.unsigned_abs().min(160)).pow(2);
        }
    }
    (energy / (126 * 126)) as u32
}
impl Image {
    fn score(&self) -> (u32, u64) {
        (
            self.sharpness / 12,
            u64::from(self.width) * u64::from(self.height),
        )
    }
}
pub fn approve_photos(
    items: &[Item],
    groups: &[Vec<Image>],
    ids: &HashSet<String>,
    rules: &crate::protection::Rules,
) -> Result<(), String> {
    let by_id: std::collections::HashMap<_, _> = items.iter().map(|f| (&f.id, f)).collect();
    let mut reviewed = 0;
    let stale = "Состав серии изменился. Повторите сравнение.";
    for group in groups
        .iter()
        .filter(|g| g.iter().any(|img| ids.contains(&img.id)))
    {
        let mut survivor = false;
        for image in group {
            let active = ids.contains(&image.id);
            let verified = by_id.get(&image.id).is_some_and(|f| {
                (!active || f.group.is_none())
                    && !rules.covers(&f.path)
                    && matches_file(f, &f.path)
                    && fs::File::open(&f.path)
                        .and_then(|file| crate::physical(&file))
                        .is_ok_and(|id| id == image.identity)
            });
            if active {
                if !verified {
                    return Err(stale.into());
                }
                reviewed += 1;
            } else if verified {
                survivor = true
            }
        }
        if !survivor {
            return Err(stale.into());
        }
    }
    if reviewed != ids.len() || ids.is_empty() {
        return Err(stale.into());
    }
    Ok(())
}
pub fn compare(
    items: &[Item],
    rules: &crate::protection::Rules,
    stop: &AtomicBool,
    event: impl FnMut(usize, &str),
) -> Result<Comparison, String> {
    compare_batch(items, rules, stop, 0, event)
}
pub fn compare_batch(
    items: &[Item],
    rules: &crate::protection::Rules,
    stop: &AtomicBool,
    previous: usize,
    mut event: impl FnMut(usize, &str),
) -> Result<Comparison, String> {
    let limit = previous.min(items.len()).saturating_add(LIMIT);
    let mut out = Comparison::default();
    let mut seen = HashSet::new();
    let mut exact = HashSet::new();
    let mut groups = Vec::<(Signature, Vec<Image>)>::new();
    for item in items
        .iter()
        .filter(|i| crate::personal(&i.kind) && raster(&i.path))
    {
        if stop.load(Ordering::Relaxed) {
            return Err("Проверка остановлена".into());
        }
        if rules.covers(&item.path) || item.group.is_some_and(|g| exact.contains(&g)) {
            continue;
        }
        if out.attempted >= limit {
            out.remaining += 1;
            out.limited = true;
            continue;
        }
        out.attempted += 1;
        if out.attempted == 1 || out.attempted.is_multiple_of(10) {
            event(out.attempted, "photos")
        }
        if !matches_file(item, &item.path) {
            out.skipped += 1;
            continue;
        }
        let identity = open(&item.path, item.size, item.modified)
            .map_err(std::io::Error::other)
            .and_then(|f| crate::physical(&f));
        let Ok(identity) = identity else {
            out.skipped += 1;
            continue;
        };
        if !seen.insert(identity) {
            out.skipped += 1;
            continue;
        }
        let Ok(img) = decode(&item.path, item.size, item.modified) else {
            *out.formats.entry(extension(&item.path)).or_default() += 1;
            out.skipped += 1;
            continue;
        };
        if img.width() < 64 || img.height() < 64 {
            out.skipped += 1;
            continue;
        }
        if let Some(g) = item.group {
            exact.insert(g);
        }
        out.checked += 1;
        let attr = Image {
            identity,
            sharpness: sharpness(&img),
            id: item.id.clone(),
            width: img.width(),
            height: img.height(),
        };
        let signature = Signature::new(&img);
        if let Some((_, matches)) = groups.iter_mut().find(|(k, _)| k.close(&signature)) {
            matches.push(attr)
        } else {
            groups.push((signature, vec![attr]))
        }
    }
    for (_, mut images) in groups.into_iter().filter(|(_, group)| group.len() > 1) {
        images.sort_by_key(|i| std::cmp::Reverse(i.score()));
        out.groups.push(images);
    }
    if stop.load(Ordering::Relaxed) {
        return Err("Проверка остановлена".into());
    }
    event(out.checked, "photos");
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;
    fn inventory(path: &Path) -> Vec<Item> {
        crate::scan(
            &[crate::Root("pictures".into(), path.into())],
            7,
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap()
        .files
    }
    #[test]
    fn small_preview_separates_resized_from_duplicates_and_unrelated() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let pattern = image::RgbImage::from_fn(256, 128, |x, y| {
            image::Rgb([x as u8, y as u8, (x / 2) as u8])
        });
        pattern.save(root.join("a.png")).unwrap();
        fs::copy(root.join("a.png"), root.join("copy.png")).unwrap();
        image::imageops::resize(&pattern, 128, 64, FilterType::Triangle)
            .save(root.join("scaled.png"))
            .unwrap();
        image::RgbImage::from_pixel(256, 128, image::Rgb([0, 10, 250]))
            .save(root.join("blue.png"))
            .unwrap();
        fs::write(root.join("bad.jpg"), "invalid").unwrap();
        let files = inventory(&root);
        let run = |stop| {
            compare(
                &files,
                &Default::default(),
                &AtomicBool::new(stop),
                |_, _| {},
            )
        };
        assert!(run(true).is_err());
        let res = run(false).unwrap();
        assert_eq!(
            (res.groups.len(), res.groups[0].len(), res.skipped),
            (1, 2, 1)
        );
        assert_eq!(res.groups[0][0].width, 256);
        let img = files
            .iter()
            .find(|i| i.path.ends_with("scaled.png"))
            .unwrap();
        let p = preview(&img.path, img.size, img.modified, true).unwrap();
        assert!(p.image.unwrap().starts_with("data:image/jpeg;base64,"));
    }
    #[test]
    fn favor_sharp_frame_and_require_a_verified_survivor() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let small = image::RgbImage::from_fn(128, 128, |x, y| {
            let v = if (x / 8 + y / 8) % 2 == 0 {
                60u8
            } else {
                200u8
            };
            image::Rgb([v, v, v])
        });
        let large = image::imageops::resize(&small, 256, 256, FilterType::Triangle);
        let blurred = image::imageops::blur(&large, 4.);
        assert!(
            sharpness(&DynamicImage::ImageRgb8(small.clone()))
                > sharpness(&DynamicImage::ImageRgb8(blurred))
        );
        small.save(root.join("a.png")).unwrap();
        large.save(root.join("b.png")).unwrap();
        let files = inventory(&root);
        let make = |i: usize| Image {
            id: files[i].id.clone(),
            width: 128,
            height: 128,
            sharpness: 50,
            identity: crate::physical(&fs::File::open(&files[i].path).unwrap()).unwrap(),
        };
        let groups = vec![vec![make(0), make(1)]];
        let ids = HashSet::from([files[0].id.clone()]);
        assert!(approve_photos(&files, &groups, &ids, &Default::default()).is_ok());
        assert!(approve_photos(
            &files,
            &groups,
            &files.iter().map(|f| f.id.clone()).collect(),
            &Default::default()
        )
        .is_err());
        fs::write(&files[1].path, b"changed").unwrap();
        assert!(approve_photos(&files, &groups, &ids, &Default::default()).is_err());
    }
    #[test]
    fn bounded_plain_text_and_changed_input() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let file = root.join("sample.txt");
        fs::write(&file, "<b>text</b>".repeat(10000)).unwrap();
        let item = inventory(&root).pop().unwrap();
        let p = preview(&file, item.size, item.modified, false).unwrap();
        assert!(p.truncated && p.text.unwrap().starts_with("<b>"));
        fs::write(&file, "changed").unwrap();
        assert!(preview(&file, item.size, item.modified, false).is_err());
        assert_eq!(decode(&file, MAX_BYTES + 1, 0).unwrap_err(), OVERSIZE);
    }
}
