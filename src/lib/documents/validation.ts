
export const MAX_FILE_SIZE = 10 * 1024 * 1024;

export async function validatePdf(
  file: File
): Promise<string | null> {
  if (file.size === 0) {
    return "The selected file is empty.";
  }

  if (file.size > MAX_FILE_SIZE) {
    return "File size must not exceed 10 MB.";
  }

  if (Array.from(file.name).length > 255) {
    return "File name must not exceed 255 characters.";
  }

  if (!file.name.toLowerCase().endsWith(".pdf")) {
    return "Only PDF files are allowed.";
  }

  if (file.type !== "application/pdf") {
    return "Invalid PDF file type.";
  }

  const header = await file
    .slice(0, 5)
    .arrayBuffer();

  const signature = new TextDecoder().decode(header);

  if (signature !== "%PDF-") {
    return "The file does not contain a valid PDF header.";
  }

  return null;
}
