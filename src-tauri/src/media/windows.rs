use super::{Preview, MAX_PIXELS};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::DynamicImage;
use std::path::Path;
use windows::{
    core::{Result, HSTRING},
    Data::Pdf::{PdfDocument, PdfPageRenderOptions},
    Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform, ColorManagementMode,
        ExifOrientationMode,
    },
    Storage::{
        FileProperties::{ThumbnailMode, ThumbnailOptions, ThumbnailType},
        StorageFile,
        Streams::{DataReader, DataWriter, IInputStream, InMemoryRandomAccessStream},
    },
    Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
};

// These synchronous joins run only on Tauri's blocking workers.
struct Apartment;
impl Apartment {
    fn begin() -> Option<Self> {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED).ok() }?;
        Some(Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { RoUninitialize() }
    }
}

fn input(bytes: &[u8]) -> Result<InMemoryRandomAccessStream> {
    let s = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&s.GetOutputStreamAt(0)?)?;
    writer.WriteBytes(bytes)?;
    writer.StoreAsync()?.join()?;
    writer.DetachStream()?;
    s.Seek(0)?;
    Ok(s)
}
fn safe_image(stream: IInputStream, len: u64) -> Option<String> {
    if len == 0 || len > 12 * 1024 * 1024 {
        return None;
    }
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    let n = reader.LoadAsync(len as u32).ok()?.join().ok()?;
    if u64::from(n) != len {
        return None;
    }
    let mut b = vec![0u8; n as usize];
    reader.ReadBytes(&mut b).ok()?;
    let kind = if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if b.starts_with(&[255, 216, 255]) {
        "jpeg"
    } else {
        return None;
    };
    Some(format!("data:image/{kind};base64,{}", STANDARD.encode(b)))
}
pub(super) fn raster(bytes: &[u8]) -> Option<DynamicImage> {
    let _apt = Apartment::begin()?;
    let s = input(bytes).ok()?;
    let decoder = BitmapDecoder::CreateAsync(&s).ok()?.join().ok()?;
    let (w, h) = (
        decoder.OrientedPixelWidth().ok()?,
        decoder.OrientedPixelHeight().ok()?,
    );
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > MAX_PIXELS || w > 16384 || h > 16384 {
        return None;
    }
    let data = decoder
        .GetPixelDataTransformedAsync(
            BitmapPixelFormat::Rgba8,
            BitmapAlphaMode::Straight,
            &BitmapTransform::new().ok()?,
            ExifOrientationMode::RespectExifOrientation,
            ColorManagementMode::DoNotColorManage,
        )
        .ok()?
        .join()
        .ok()?
        .DetachPixelData()
        .ok()?;
    Some(DynamicImage::ImageRgba8(image::RgbaImage::from_raw(
        w,
        h,
        data.to_vec(),
    )?))
}
pub(super) fn pdf(bytes: &[u8], thumb: bool, p: &mut Preview) -> Option<()> {
    let _apt = Apartment::begin()?;
    let s = input(bytes).ok()?;
    let doc = PdfDocument::LoadFromStreamAsync(&s).ok()?.join().ok()?;
    p.pages = doc.PageCount().ok();
    let page = doc.GetPage(0).ok()?;
    let dims = page.Size().ok()?;
    if !dims.Width.is_finite() || !dims.Height.is_finite() || dims.Width <= 0. || dims.Height <= 0.
    {
        return None;
    }
    let edge = if thumb { 224 } else { 1450 };
    let opts = PdfPageRenderOptions::new().ok()?;
    if dims.Width > dims.Height {
        opts.SetDestinationWidth(edge).ok()?
    } else {
        opts.SetDestinationHeight(edge).ok()?
    }
    let out = InMemoryRandomAccessStream::new().ok()?;
    page.RenderWithOptionsToStreamAsync(&out, &opts)
        .ok()?
        .join()
        .ok()?;
    p.image = safe_image(out.GetInputStreamAt(0).ok()?, out.Size().ok()?);
    Some(())
}
// Avoid extraction handlers that could fetch an online original. The
// caller separately verifies a fully resident placeholder and the account.
pub(super) fn cached_picture(path: &Path) -> Option<String> {
    let _apt = Apartment::begin()?;
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.as_os_str()))
        .ok()?
        .join()
        .ok()?;
    let img = file
        .GetThumbnailAsync(
            ThumbnailMode::PicturesView,
            768,
            ThumbnailOptions::ReturnOnlyIfCached,
        )
        .ok()?
        .join()
        .ok()?;
    if img.Type().ok()? != ThumbnailType::Image {
        return None;
    }
    safe_image(img.GetInputStreamAt(0).ok()?, img.Size().ok()?)
}
pub(super) fn properties(path: &Path, kind: &str, thumb: bool, p: &mut Preview) -> Option<()> {
    let _apt = Apartment::begin()?;
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.as_os_str()))
        .ok()?
        .join()
        .ok()?;
    let props = file.Properties().ok()?;
    if kind == "photo" {
        let photo = props.GetImagePropertiesAsync().ok()?.join().ok()?;
        p.taken = photo
            .DateTaken()
            .ok()
            .and_then(|d| d.UniversalTime.checked_sub(116_444_736_000_000_000))
            .and_then(|n| u64::try_from(n).ok())
            .map(|n| n / 10_000);
    } else if kind == "audio" {
        let audio = props.GetMusicPropertiesAsync().ok()?.join().ok()?;
        p.duration = audio
            .Duration()
            .ok()
            .and_then(|v| u64::try_from(v.Duration).ok())
            .map(|n| n / 10_000);
    } else if kind == "video" {
        if let Some(video) = props
            .GetVideoPropertiesAsync()
            .ok()
            .and_then(|op| op.join().ok())
        {
            p.duration = video
                .Duration()
                .ok()
                .and_then(|v| u64::try_from(v.Duration).ok())
                .map(|n| n / 10_000);
            p.width = video.Width().ok().filter(|n| *n > 0);
            p.height = video.Height().ok().filter(|n| *n > 0);
        }
        let poster = file
            .GetThumbnailAsync(
                ThumbnailMode::VideosView,
                if thumb { 240 } else { 1280 },
                ThumbnailOptions::None,
            )
            .ok()?
            .join()
            .ok()?;
        if poster.Type().ok()? == ThumbnailType::Image {
            p.image = safe_image(poster.GetInputStreamAt(0).ok()?, poster.Size().ok()?)
        }
    }
    Some(())
}
