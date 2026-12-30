import { PDFDocument, degrees, rgb } from "pdf-lib";
import jpeg from "jpeg-js";

export function minimalVectorPdf() {
  const stream = "0 0 0 rg 10 10 30 30 re f\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += "xref\n0 5\n0000000000 65535 f \n";
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

export function encryptedPdf({ userPassword = false } = {}) {
  const stream = "BT /F1 12 Tf 20 100 Td (Pluma) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Filter /Standard /V 1 /R 2 /O <${"00".repeat(32)}> /U <${"11".repeat(32)}> /P ${userPassword ? -4 : -44} >>`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

export async function illustratedPdf() {
  const pdf = await PDFDocument.create();
  const image = await pdf.embedJpg(noisyJpeg(1800, 1200, 95, "photo"));
  const page = pdf.addPage([612, 792]);
  page.drawImage(image, { x: 36, y: 180, width: 540, height: 360 });
  page.drawText("Pluma selectable text — page 1", { x: 48, y: 700, size: 22, color: rgb(0.1, 0.1, 0.1) });
  const rotated = pdf.addPage([400, 520]);
  rotated.setCropBox(20, 30, 340, 440);
  rotated.setRotation(degrees(90));
  rotated.drawText("Pluma selectable text — page 2", { x: 40, y: 420, size: 18 });
  return pdf.save({ useObjectStreams: false });
}

export async function searchableScanPdf() {
  const pdf = await PDFDocument.create();
  const image = await pdf.embedJpg(noisyJpeg(1600, 2100, 94, "scan"));
  for (const index of [1, 2]) {
    const page = pdf.addPage([612, 792]);
    page.drawImage(image, { x: 24, y: 24, width: 564, height: 744 });
    page.drawText(`Pluma selectable text — page ${index}`, {
      x: 48,
      y: 740,
      size: 16,
      opacity: 0,
    });
  }
  return pdf.save({ useObjectStreams: false });
}

function noisyJpeg(width, height, quality, style) {
  const data = Buffer.alloc(width * height * 4);
  let noise = 19;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      noise = (1664525 * noise + 1013904223) >>> 0;
      const grain = noise >>> 27;
      const offset = (y * width + x) * 4;
      if (style === "scan") {
        const ink = y % 92 < 9 && x % 164 < 132 && x > 110 && x < width - 190;
        const value = ink ? 48 + grain : 218 + grain;
        data[offset] = value;
        data[offset + 1] = value;
        data[offset + 2] = value - 8;
      } else {
        data[offset] = 25 + Math.floor((175 * x) / width) + grain;
        data[offset + 1] = 40 + Math.floor((140 * y) / height) + grain;
        data[offset + 2] = 75 + Math.floor((110 * (x + y)) / (width + height)) + grain;
      }
      data[offset + 3] = 255;
    }
  }
  return jpeg.encode({ data, width, height }, quality).data;
}
