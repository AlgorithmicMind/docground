import { promises as fs } from "fs";
import path from "path";
import sharp from "sharp";
import { fileURLToPath } from "url";
import { PDFDocument, PageSizes, StandardFonts, rgb } from "pdf-lib";

const FIXTURES_DIR = fileURLToPath(new URL("../tests/fixtures", import.meta.url));

interface TableCell {
  text: string;
  x: number;
  width: number;
}

interface TableRow {
  cells: TableCell[];
}

function rowCells(headers: string[], row: string[], widths: number[], startX: number): TableCell[] {
  let x = startX;
  return row.map((text, i) => {
    const cell: TableCell = { text, x, width: widths[i] };
    x += widths[i];
    return cell;
  });
}

function tableRows(
  headers: string[],
  rows: string[][],
  widths: number[],
  startX: number,
  startY: number,
  rowHeight: number,
  headerColor: string,
  rowColor: string
): string {
  let y = startY;
  const allRows = [headers, ...rows];
  let svg = "";

  for (let i = 0; i < allRows.length; i++) {
    const isHeader = i === 0;
    const cells = rowCells(headers, allRows[i], widths, startX);
    const fill = isHeader ? headerColor : i % 2 === 0 ? rowColor : "#ffffff";

    svg += `<g transform="translate(0, ${y})">`;
    svg += `<rect x="${startX}" y="0" width="${widths.reduce((a, b) => a + b, 0)}" height="${rowHeight}" fill="${fill}" stroke="#dddddd" stroke-width="1"/>`;
    for (const cell of cells) {
      svg += `<text x="${cell.x + 12}" y="${rowHeight / 2 + 7}" font-family="Arial, sans-serif" font-size="20" fill="#222222">${escapeXml(cell.text)}</text>`;
    }
    svg += `</g>`;
    y += rowHeight;
  }

  return svg;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function invoiceSVG(): string {
  const widths = [360, 100, 160, 100, 160];
  const startX = 80;
  const rowHeight = 50;
  const tableY = 520;
  const headerColor = "#f2f2f2";
  const rowColor = "#fafafa";

  const headers = ["Item", "Qty", "Unit Price", "VAT", "Total"];
  const rows = [
    ["Consulting Services", "2", "$250.00", "21%", "$605.00"],
    ["Software Development", "1", "$300.00", "21%", "$363.00"],
    ["Hosting Plan", "1", "$200.00", "21%", "$242.00"],
  ];

  const tableW = widths.reduce((a, b) => a + b, 0);
  const tableH = (rows.length + 1) * rowHeight;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600">
    <rect width="1200" height="1600" fill="#ffffff"/>

    <text x="80" y="90" font-family="Arial, sans-serif" font-size="52" font-weight="bold" fill="#1a1a1a">INVOICE</text>

    <text x="80" y="150" font-family="Arial, sans-serif" font-size="26" font-weight="bold" fill="#333333">DocGround Supplies</text>
    <text x="80" y="185" font-family="Arial, sans-serif" font-size="20" fill="#555555">123 Innovation Street, Tech City</text>
    <text x="80" y="215" font-family="Arial, sans-serif" font-size="20" fill="#555555">support@docground.dev</text>

    <text x="820" y="150" font-family="Arial, sans-serif" font-size="22" font-weight="bold" fill="#333333">Invoice Number:</text>
    <text x="820" y="180" font-family="Arial, sans-serif" font-size="22" fill="#555555">INV-2026-0842</text>

    <text x="820" y="220" font-family="Arial, sans-serif" font-size="22" font-weight="bold" fill="#333333">Date:</text>
    <text x="820" y="250" font-family="Arial, sans-serif" font-size="22" fill="#555555">2026-08-30</text>

    <text x="80" y="310" font-family="Arial, sans-serif" font-size="24" font-weight="bold" fill="#333333">Bill To:</text>
    <text x="80" y="345" font-family="Arial, sans-serif" font-size="22" fill="#555555">Acme Corporation</text>
    <text x="80" y="375" font-family="Arial, sans-serif" font-size="20" fill="#555555">456 Industry Blvd, Commerce Town</text>

    ${tableRows(headers, rows, widths, startX, tableY, rowHeight, headerColor, rowColor)}

    <g transform="translate(${startX}, ${tableY + tableH + 40})">
      <rect x="0" y="0" width="${tableW}" height="140" fill="#f9f9f9" stroke="#dddddd" stroke-width="1"/>
      <text x="${tableW - 20}" y="40" text-anchor="end" font-family="Arial, sans-serif" font-size="22" fill="#333333">Subtotal: $1,000.00</text>
      <text x="${tableW - 20}" y="80" text-anchor="end" font-family="Arial, sans-serif" font-size="22" fill="#333333">Tax (21%): $210.00</text>
      <text x="${tableW - 20}" y="120" text-anchor="end" font-family="Arial, sans-serif" font-size="26" font-weight="bold" fill="#1a1a1a">Total: $1,210.00</text>
    </g>

    <text x="80" y="1520" font-family="Arial, sans-serif" font-size="18" fill="#888888">Thank you for your business. Payment due within 30 days.</text>
  </svg>`;
}

function labReportSVG(): string {
  const widths = [340, 120, 120, 240];
  const startX = 80;
  const rowHeight = 55;
  const tableY = 480;
  const headerColor = "#e8f4f8";
  const rowColor = "#f8fcfd";

  const headers = ["Marker", "Value", "Unit", "Reference Range"];
  const rows = [
    ["Glucose", "95", "mg/dL", "70 - 100"],
    ["Total Cholesterol", "190", "mg/dL", "< 200"],
    ["HDL", "55", "mg/dL", "> 40"],
    ["LDL", "110", "mg/dL", "< 130"],
    ["Triglycerides", "140", "mg/dL", "< 150"],
  ];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600">
    <rect width="1200" height="1600" fill="#ffffff"/>

    <text x="80" y="90" font-family="Arial, sans-serif" font-size="48" font-weight="bold" fill="#1a4d6e">LABORATORY REPORT</text>

    <text x="80" y="150" font-family="Arial, sans-serif" font-size="24" font-weight="bold" fill="#333333">Patient Information</text>
    <text x="80" y="190" font-family="Arial, sans-serif" font-size="22" fill="#555555">Name: John Doe</text>
    <text x="80" y="225" font-family="Arial, sans-serif" font-size="22" fill="#555555">Date of Birth: 1985-03-15</text>
    <text x="80" y="260" font-family="Arial, sans-serif" font-size="22" fill="#555555">Patient ID: PAT-987654</text>
    <text x="80" y="295" font-family="Arial, sans-serif" font-size="22" fill="#555555">Report Date: 2026-08-30</text>

    <text x="80" y="370" font-family="Arial, sans-serif" font-size="26" font-weight="bold" fill="#1a4d6e">Biomarkers</text>

    ${tableRows(headers, rows, widths, startX, tableY, rowHeight, headerColor, rowColor)}

    <text x="80" y="1450" font-family="Arial, sans-serif" font-size="18" fill="#888888">Reference ranges are indicative. Consult your physician for interpretation.</text>
  </svg>`;
}

async function logoPng(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">
    <rect width="120" height="120" fill="#1a4f6e" rx="16"/>
    <text x="60" y="88" font-family="Arial, sans-serif" font-size="72" font-weight="bold" fill="#ffffff" text-anchor="middle">D</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function renderSVGToFile(svg: string, filename: string) {
  const outPath = path.join(FIXTURES_DIR, filename);
  await fs.mkdir(FIXTURES_DIR, { recursive: true });
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  await fs.writeFile(outPath, buffer);
  const { size } = await fs.stat(outPath);
  console.log(`Generated ${outPath} (${(size / 1024).toFixed(1)} KB)`);
}

async function contractPDF(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const helvetica = await pdf.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const times = await pdf.embedFont(StandardFonts.TimesRoman);
  const logoImage = await pdf.embedPng(await logoPng());

  // Page 1
  const page1 = pdf.addPage(PageSizes.A4);
  const { width, height } = page1.getSize();

  // Logo and company header.
  page1.drawImage(logoImage, {
    x: 50,
    y: 720,
    width: 60,
    height: 60,
  });
  page1.drawText("DOCGROUND LEGAL", {
    x: 120,
    y: 770,
    size: 20,
    font: helveticaBold,
    color: rgb(0.11, 0.31, 0.45),
  });
  page1.drawText("123 Justice Avenue, Suite 500", {
    x: 120,
    y: 750,
    size: 10,
    font: helvetica,
    color: rgb(0.35, 0.35, 0.35),
  });
  page1.drawText("legal@docground.dev", {
    x: 120,
    y: 735,
    size: 10,
    font: helvetica,
    color: rgb(0.35, 0.35, 0.35),
  });

  // Title
  page1.drawText("SERVICE AGREEMENT", {
    x: 60,
    y: height - 200,
    size: 24,
    font: helveticaBold,
    color: rgb(0.1, 0.1, 0.1),
  });

  // Parties
  const partyText =
    "This Service Agreement (the \"Agreement\") is entered into as of September 1, 2026 (the \"Effective Date\"), by and between DocGround Legal Services, a corporation with its principal place of business at 123 Justice Avenue, Suite 500 (the \"Provider\"), and Horizon Ventures LLC, a limited liability company with its principal place of business at 789 Enterprise Road, Suite 100 (the \"Client\").";
  page1.drawText(partyText, {
    x: 60,
    y: height - 250,
    size: 11,
    font: times,
    color: rgb(0.1, 0.1, 0.1),
    maxWidth: width - 120,
    lineHeight: 16,
  });

  // Recitals
  page1.drawText("Recitals", {
    x: 60,
    y: height - 320,
    size: 14,
    font: helveticaBold,
    color: rgb(0.1, 0.1, 0.1),
  });
  const recitals =
    "A. The Provider is engaged in the business of providing advanced document processing, structured data extraction and visual-grounding services.\nB. The Client desires to retain the Provider to perform such services in connection with the Client's contract management and compliance workflows.\nC. The Provider has agreed to provide the Services to the Client on the terms and conditions set forth herein.";
  page1.drawText(recitals, {
    x: 60,
    y: height - 345,
    size: 11,
    font: times,
    color: rgb(0.1, 0.1, 0.1),
    maxWidth: width - 120,
    lineHeight: 16,
  });

  // Agreement
  page1.drawText("Agreement", {
    x: 60,
    y: height - 460,
    size: 14,
    font: helveticaBold,
    color: rgb(0.1, 0.1, 0.1),
  });

  const clauses = [
    "1. Term. The term of this Agreement begins on the Effective Date and continues for a period of twelve (12) months, unless terminated earlier in accordance with this Agreement.",
    "2. Services. The Provider shall deliver multimodal extraction, visual grounding and invariant validation services as described in Exhibit A.",
    "3. Fees. The Client shall pay the Provider a monthly fee of EUR 4,500.00, due within fifteen (15) days from the date of each invoice.",
    "4. Confidentiality. Each party shall keep confidential all proprietary information disclosed during the term of this Agreement.",
    "5. Governing Law. This Agreement shall be governed by and construed in accordance with the laws of the State of California, USA, without regard to its conflict of laws principles.",
  ];

  let y = height - 490;
  for (const clause of clauses) {
    const dim = times.widthOfTextAtSize(clause, 11);
    const maxWidth = width - 120;
    // Estimate whether it wraps using simple heuristic based on the first line.
    page1.drawText(clause, {
      x: 60,
      y,
      size: 11,
      font: times,
      color: rgb(0.1, 0.1, 0.1),
      maxWidth,
      lineHeight: 16,
    });
    const lines = Math.ceil(dim / maxWidth) + 1;
    y -= lines * 16 + 8;
  }

  // Page 2
  const page2 = pdf.addPage(PageSizes.A4);
  const h2 = page2.getSize().height;

  page2.drawText("6. Intellectual Property. All pre-existing intellectual property remains the property of its respective owner. Deliverables generated specifically for the Client shall be deemed work made for hire.", {
    x: 60,
    y: h2 - 80,
    size: 11,
    font: times,
    color: rgb(0.1, 0.1, 0.1),
    maxWidth: page2.getSize().width - 120,
    lineHeight: 16,
  });

  page2.drawText("7. Limitation of Liability. Except for breaches of confidentiality or gross negligence, each party's aggregate liability shall not exceed the total amount paid or payable by the Client under this Agreement in the twelve (12) months preceding the claim.", {
    x: 60,
    y: h2 - 150,
    size: 11,
    font: times,
    color: rgb(0.1, 0.1, 0.1),
    maxWidth: page2.getSize().width - 120,
    lineHeight: 16,
  });

  page2.drawText("8. Signatures. The parties have executed this Agreement as of the Effective Date.", {
    x: 60,
    y: h2 - 230,
    size: 11,
    font: times,
    color: rgb(0.1, 0.1, 0.1),
    maxWidth: page2.getSize().width - 120,
    lineHeight: 16,
  });

  // Signature table
  page2.drawRectangle({ x: 60, y: h2 - 320, width: 230, height: 1, color: rgb(0, 0, 0) });
  page2.drawText("Provider: DocGround Legal Services", { x: 60, y: h2 - 335, size: 10, font: helvetica });
  page2.drawText("By: _________________________", { x: 60, y: h2 - 350, size: 10, font: helvetica });
  page2.drawText("Date: 2026-09-01", { x: 60, y: h2 - 365, size: 10, font: helvetica });

  page2.drawRectangle({ x: 320, y: h2 - 320, width: 230, height: 1, color: rgb(0, 0, 0) });
  page2.drawText("Client: Horizon Ventures LLC", { x: 320, y: h2 - 335, size: 10, font: helvetica });
  page2.drawText("By: _________________________", { x: 320, y: h2 - 350, size: 10, font: helvetica });
  page2.drawText("Date: 2026-09-01", { x: 320, y: h2 - 365, size: 10, font: helvetica });

  page2.drawText("Contract metadata: effectiveDate=2026-09-01; termMonths=12; monthlyFee=4500; currency=EUR; provider=DocGround Legal Services; client=Horizon Ventures LLC; governingLaw=California, USA.", {
    x: 60,
    y: 60,
    size: 8,
    font: helvetica,
    color: rgb(0.4, 0.4, 0.4),
    maxWidth: page2.getSize().width - 120,
    lineHeight: 12,
  });

  return pdf.save();
}

async function renderPDFFile(filename: string) {
  const outPath = path.join(FIXTURES_DIR, filename);
  await fs.mkdir(FIXTURES_DIR, { recursive: true });
  const bytes = await contractPDF();
  await fs.writeFile(outPath, Buffer.from(bytes));
  const { size } = await fs.stat(outPath);
  console.log(`Generated ${outPath} (${(size / 1024).toFixed(1)} KB)`);
}

async function main() {
  await renderSVGToFile(invoiceSVG(), "sample_invoice.png");
  await renderSVGToFile(labReportSVG(), "sample_lab_report.png");
  await renderPDFFile("sample_contract.pdf");
  console.log("Fixtures generated successfully.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
