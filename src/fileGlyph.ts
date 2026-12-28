import {
  Download,
  File,
  FileArchive,
  FileImage,
  FileText,
  FileVideo,
  Music,
  type Glyph,
} from "./Glyphs";

// Shared visual classification. The extension cannot authorize an installer,
// a file preview, or a cleanup action. Those use the scanner's own evidence.
const types = {
  image: FileImage,
  video: FileVideo,
  audio: Music,
  archive: FileArchive,
  installer: Download,
  doc: FileText,
  other: File,
} satisfies Record<string, Glyph>;

function extension(path: string) {
  const pos = path.lastIndexOf(".");
  return pos <= Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"))
    ? ""
    : path.slice(pos + 1).toLowerCase();
}
function classify(ext: string): keyof typeof types {
  if (
    /^(jpg|jpeg|png|bmp|heic|heif|dng|cr2|nef|arw|rw2|gif|webp|tif|tiff|raw|avif)$/.test(
      ext,
    )
  )
    return "image";
  if (/^(wmv|mp4|mov|avi|mkv|webm|m4v)$/.test(ext)) return "video";
  if (/^(mp3|wav|flac|m4a|ogg|aac)$/.test(ext)) return "audio";
  if (/^(zip|rar|gz|7z|tar|bz2|xz|tgz|zst)$/.test(ext)) return "archive";
  if (/^(exe|msi|msix|msixbundle|appxbundle|appx)$/.test(ext))
    return "installer";
  if (/^(doc|docx|pdf|xls|xlsx|ppt|pptx|rtf|txt|odt|md|csv)$/.test(ext))
    return "doc";
  return "other";
}
export const typeOf = (file: { path: string }) =>
  classify(extension(file.path));
export function fileGlyph(path: string, fallback: Glyph = File): Glyph {
  const ext = extension(path);
  // An artwork source is recognizable even if a thumbnail can't be decoded.
  if (/^(psd|psb|ai|svg|cdr|afphoto|sketch)$/.test(ext)) return FileImage;
  if (/^(json|jsonc|log|ini|yaml|yml|xml|toml)$/.test(ext)) return FileText;
  const type = classify(ext);
  return type === "other" ? fallback : types[type];
}
