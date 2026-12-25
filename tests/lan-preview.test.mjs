import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { LanFileServer, safeDownloadMime } from "../src/lan-server.mjs";
import {
  classifyPreviewMode,
  isPreviewableFile,
  parseXlsxBuffer,
  parseDelimitedBuffer,
  parseSpreadsheetFile,
  renderSpreadsheetPreviewPage,
  renderMarkdownToSafeHtml,
  colRefToIndex,
  indexToColLetter,
  MAX_CELL_TEXT_CHARS,
  MAX_PREVIEW_TOTAL_CELLS,
} from "../src/lan-preview.mjs";

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const mkTempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "qq-lan-preview-"));

// Minimal valid ZIP builder (supports stored & deflate + optional encrypted flag)
function buildZip(files, { method = 8, flags = 0 } = {}) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  // CRC-32 helper
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = buf => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, "utf8");
    const rawBuf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), "utf8");
    const compBuf = method === 8 ? zlib.deflateRawSync(rawBuf) : rawBuf;
    const crc = crc32(rawBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function makeSampleXlsx({ date1904 = false } = {}) {
  return buildZip({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <workbookPr date1904="${date1904 ? "1" : "0"}"/>
  <sheets>
    <sheet name="玩家汇总" sheetId="1" r:id="rId1"/>
    <sheet name="道具&lt;script&gt;" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml"/>
</Relationships>`,
    "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <si><t>总览报表</t></si>
  <si><r><t>玩家</t></r><r><t>昵称</t></r><rPh sb="0" eb="2"><t>wanjia</t></rPh></si>
  <si><t>日期</t></si>
  <si><t>占比</t></si>
  <si><t>&lt;img src=x onerror=alert(1)&gt;</t></si>
</sst>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="yyyy/mm/dd hh:mm"/>
  </numFmts>
  <cellXfs count="4">
    <xf numFmtId="0"/>
    <xf numFmtId="14"/>
    <xf numFmtId="164"/>
    <xf numFmtId="9"/>
  </cellXfs>
</styleSheet>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="s"><v>0</v></c>
    </row>
    <row r="2">
      <c r="A2" t="s"><v>1</v></c>
      <c r="B2" t="s"><v>2</v></c>
      <c r="C2" t="s"><v>3</v></c>
    </row>
    <row r="3">
      <c r="A3" t="s"><v>4</v></c>
      <c r="B3" s="1"><v>${date1904 ? "44919" : "46381"}</v></c>
      <c r="C3" s="3"><v>0.256</v></c>
    </row>
    <row r="4">
      <c r="A4" t="inlineStr"><is><t>内联文本</t></is></c>
      <c r="B4" s="2"><v>${date1904 ? "44919.5" : "46381.5"}</v></c>
      <c r="C4" t="b"><v>1</v></c>
    </row>
    <row r="5">
      <c r="A5" t="str"><f>CONCAT("A","B")</f><v>公式结果</v></c>
      <c r="B5" t="e"><v>#DIV/0!</v></c>
      <c r="C5"><v>12.300000000000001</v></c>
    </row>
  </sheetData>
  <mergeCells count="1">
    <mergeCell ref="A1:C1"/>
  </mergeCells>
</worksheet>`,
    "xl/worksheets/sheet2.xml": `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>道具ID</t></is></c>
      <c r="B1" t="inlineStr"><is><t>数量</t></is></c>
    </row>
    <row r="2">
      <c r="A2"><v>10001</v></c>
      <c r="B2"><v>99</v></c>
    </row>
  </sheetData>
</worksheet>`,
  });
}

test("preview classification and column coordinate helpers cover all supported extensions", () => {
  assert.equal(classifyPreviewMode("report.html"), "html");
  assert.equal(classifyPreviewMode("INDEX.HTM"), "html");
  assert.equal(classifyPreviewMode("data.xlsx"), "excel");
  assert.equal(classifyPreviewMode("macro.xlsm"), "excel");
  assert.equal(classifyPreviewMode("legacy.xls"), "excel");
  assert.equal(classifyPreviewMode("export.csv"), "excel");
  assert.equal(classifyPreviewMode("export.tsv"), "excel");
  assert.equal(classifyPreviewMode("README.md"), "markdown");
  assert.equal(classifyPreviewMode("chart.svg"), "svg");
  assert.equal(classifyPreviewMode("doc.pdf"), "inline");
  assert.equal(classifyPreviewMode("shot.png"), "inline");
  assert.equal(classifyPreviewMode("notes.txt"), "inline");
  assert.equal(classifyPreviewMode("data.json"), "inline");
  assert.equal(classifyPreviewMode("archive.zip"), "download");
  assert.equal(classifyPreviewMode("paper.docx"), "download");
  assert.equal(isPreviewableFile("report.html"), true);
  assert.equal(isPreviewableFile("data.xlsx"), true);
  assert.equal(isPreviewableFile("archive.zip"), false);

  assert.equal(colRefToIndex("A"), 0);
  assert.equal(colRefToIndex("Z"), 25);
  assert.equal(colRefToIndex("AA"), 26);
  assert.equal(indexToColLetter(0), "A");
  assert.equal(indexToColLetter(25), "Z");
  assert.equal(indexToColLetter(26), "AA");
});

test("parseXlsxBuffer parses multi-sheet workbook, rich strings without phonetic duplication, dates, percents, floats, and merged cells", () => {
  const xlsx = makeSampleXlsx({ date1904: false });
  const parsed = parseXlsxBuffer(xlsx);
  assert.equal(parsed.totalSheets, 2);
  assert.equal(parsed.truncatedSheets, false);

  const s1 = parsed.sheets[0];
  assert.equal(s1.name, "玩家汇总");
  assert.equal(s1.rows[0][0].text, "总览报表");
  assert.equal(s1.merges.length, 1);
  assert.deepEqual(s1.merges[0], { r1: 0, c1: 0, r2: 0, c2: 2 });
  // Phonetic guide <rPh>wanjia</rPh> must NOT be appended to rich text
  assert.equal(s1.rows[1][0].text, "玩家昵称");
  assert.equal(s1.rows[2][0].text, "<img src=x onerror=alert(1)>");
  assert.equal(s1.rows[2][1].text, "2026-12-25");
  assert.equal(s1.rows[2][2].text, "25.6%");
  assert.equal(s1.rows[3][0].text, "内联文本");
  assert.equal(s1.rows[3][1].text, "2026-12-25 12:00:00");
  assert.equal(s1.rows[3][2].text, "TRUE");
  assert.equal(s1.rows[4][0].text, "公式结果");
  assert.equal(s1.rows[4][1].text, "#DIV/0!");
  assert.equal(s1.rows[4][2].text, "12.3");

  const s2 = parsed.sheets[1];
  assert.equal(s2.name, "道具<script>");
  assert.equal(s2.rows[1][0].text, "10001");
  assert.equal(s2.rows[1][1].text, "99");

  // Also verify 1904 date system workbook
  const parsed1904 = parseXlsxBuffer(makeSampleXlsx({ date1904: true }));
  assert.equal(parsed1904.sheets[0].rows[2][1].text, "2026-12-25");
  assert.equal(parsed1904.sheets[0].rows[3][1].text, "2026-12-25 12:00:00");
});

test("parseDelimitedBuffer handles RFC 4180 quotes/newlines, UTF-8 BOM, GB18030 Chinese CSV, and truncation caps", () => {
  // UTF-8 BOM + quoted comma + escaped quote + embedded newline
  const bomCsv = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(`姓名,说明,金额\r\n"张三","含,逗号和""引号""\n第二行",123.5\r\n李四,普通,42\r\n`, "utf8"),
  ]);
  const parsedCsv = parseDelimitedBuffer(bomCsv, ",");
  assert.equal(parsedCsv.sheets[0].rows.length, 3);
  assert.equal(parsedCsv.sheets[0].rows[0][0].text, "姓名");
  assert.equal(parsedCsv.sheets[0].rows[1][1].text, '含,逗号和"引号"\n第二行');
  assert.equal(parsedCsv.sheets[0].rows[1][2].isNumber, true);

  // GBK / GB18030 Chinese CSV ("中文,数值\r\n测试,100")
  const gbkBytes = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0x2c, 0xca, 0xfd, 0xd6, 0xb5, 0x0d, 0x0a, 0xb2, 0xe2, 0xca, 0xd4, 0x2c, 0x31, 0x30, 0x30]);
  const parsedGbk = parseDelimitedBuffer(gbkBytes, ",");
  assert.equal(parsedGbk.sheets[0].rows[0][0].text, "中文");
  assert.equal(parsedGbk.sheets[0].rows[1][0].text, "测试");
  assert.equal(parsedGbk.sheets[0].rows[1][1].text, "100");

  // Row/col truncation limits
  const manyRows = Array.from({ length: 10 }, (_, i) => `r${i},c1,c2,c3`).join("\n");
  const capped = parseDelimitedBuffer(Buffer.from(manyRows, "utf8"), ",", { maxRows: 3, maxCols: 2 });
  assert.equal(capped.sheets[0].rows.length, 3);
  assert.equal(capped.sheets[0].colCount, 2);
  assert.equal(capped.sheets[0].totalRows, 10);
  assert.equal(capped.sheets[0].totalCols, 4);
  assert.equal(capped.sheets[0].truncatedRows, true);
  assert.equal(capped.sheets[0].truncatedCols, true);
});

test("parseSpreadsheetFile guards against legacy binary .xls, encrypted .xlsx, and zip bombs gracefully", () => {
  const ole2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
  const legacyXls = parseSpreadsheetFile("old.xls", ole2);
  assert.ok(legacyXls.errorReason.includes(".xls"));

  const encryptedXlsx = parseSpreadsheetFile("secret.xlsx", ole2);
  assert.ok(encryptedXlsx.errorReason.includes("加密"));

  const flagEncryptedZip = buildZip({ "xl/workbook.xml": "<workbook/>" }, { flags: 0x01 });
  const encZipRes = parseSpreadsheetFile("flag.xlsx", flagEncryptedZip);
  assert.ok(encZipRes.errorReason.includes("加密"));

  // Zip-bomb guard: highly compressible XML payload exceeding maxEntryBytes
  const hugeXml = "<sst>" + "A".repeat(200000) + "</sst>";
  const bombZip = buildZip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="S1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": hugeXml,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData/></worksheet>`,
  });
  const bombRes = parseSpreadsheetFile("bomb.xlsx", bombZip, { maxEntryBytes: 10000 });
  assert.ok(bombRes.errorReason.includes("安全上限"));
});

test("renderMarkdownToSafeHtml renders GFM structures and neutralizes XSS & javascript: links", () => {
  const md = [
    "# 标题 <script>alert(1)</script>",
    "",
    "普通段落 **加粗** *斜体* `<code>` [安全链接](https://example.com) [恶意链接](javascript:alert(1))",
    "",
    "| 名称 | 数值 |",
    "| :--- | ---: |",
    "| 道具 | 42 |",
    "",
    "- [x] 已完成",
    "- [ ] 待处理",
    "",
    "```js",
    "const x = '<script>';",
    "```",
  ].join("\n");
  const html = renderMarkdownToSafeHtml(md);
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes('href="https://example.com"'));
  assert.ok(!html.includes("javascript:alert"));
  assert.ok(html.includes("<table>"));
  assert.ok(html.includes('style="text-align:right"'));
  assert.ok(html.includes('type="checkbox" disabled checked'));
  assert.ok(html.includes("<pre><code>const x = &#39;&lt;script&gt;&#39;;</code></pre>"));
});

test("LanFileServer serves HTML, Excel, CSV, Markdown, PDF, SVG, and ZIP with correct preview/download headers and portal buttons", async () => {
  const dir = mkTempDir();
  const server = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
  try {
    const st = await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [
        { botId: "bot1", groupOpenid: "grp-prev", label: "预览测试群", allowed: true },
        { botId: "bot1", groupOpenid: "grp-other", label: "隔离群", allowed: true },
      ],
    });

    const htmlBuf = Buffer.from("<!doctype html><html><body><h1>交互报表</h1><script>window.ok=1;</script></body></html>");
    const xlsxBuf = makeSampleXlsx();
    const csvBuf = Buffer.from("角色,等级\n战士,80\n法师,75\n", "utf8");
    const mdBuf = Buffer.from("# 周报\n\n- 完成 Excel 预览\n<script>bad()</script>", "utf8");
    const pdfBuf = Buffer.from("%PDF-1.4 fake pdf bytes");
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle r="10"/></svg>');
    const zipBuf = Buffer.from("PK\x03\x04zip-archive-bytes");

    const pub = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "grp-prev",
      note: "测试备注 <b>ok</b>",
      items: [
        { buffer: htmlBuf, fileName: "report.html", sha256: sha256(htmlBuf) },
        { buffer: xlsxBuf, fileName: "stats.xlsx", sha256: sha256(xlsxBuf) },
        { buffer: csvBuf, fileName: "roles.csv", sha256: sha256(csvBuf) },
        { buffer: mdBuf, fileName: "weekly.md", sha256: sha256(mdBuf) },
        { buffer: pdfBuf, fileName: "manual.pdf", sha256: sha256(pdfBuf) },
        { buffer: svgBuf, fileName: "diagram.svg", sha256: sha256(svgBuf) },
        { buffer: zipBuf, fileName: "bundle.zip", sha256: sha256(zipBuf) },
      ],
    });
    const byName = name => pub.files.find(f => f.file_name === name);

    // 1. HTML opens inline with opaque-origin sandbox CSP; ?download=1 forces octet-stream attachment
    const htmlView = await fetch(byName("report.html").download_url);
    assert.equal(htmlView.status, 200);
    assert.equal(htmlView.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(htmlView.headers.get("content-disposition") || "", /^inline;/);
    const htmlCsp = htmlView.headers.get("content-security-policy") || "";
    assert.ok(htmlCsp.includes("sandbox") && htmlCsp.includes("allow-scripts"));
    assert.ok(!htmlCsp.includes("allow-same-origin"));
    assert.deepEqual(Buffer.from(await htmlView.arrayBuffer()), htmlBuf);

    const htmlDl = await fetch(byName("report.html").download_url + "?download=1");
    assert.equal(htmlDl.headers.get("content-type"), "application/octet-stream");
    assert.match(htmlDl.headers.get("content-disposition") || "", /^attachment;/);

    // 2. Excel renders interactive multi-sheet HTML preview with escaped XSS, merged cells, and ?download=1 link
    const xlsxView = await fetch(byName("stats.xlsx").download_url);
    assert.equal(xlsxView.status, 200);
    assert.equal(xlsxView.headers.get("content-type"), "text/html; charset=utf-8");
    const xlsxHtml = await xlsxView.text();
    assert.ok(xlsxHtml.includes("玩家汇总"));
    assert.ok(xlsxHtml.includes("道具&lt;script&gt;"));
    assert.ok(!xlsxHtml.includes("<img src=x onerror=alert(1)>"));
    assert.ok(xlsxHtml.includes("&lt;img src=x onerror=alert(1)&gt;"));
    assert.ok(xlsxHtml.includes('colspan="3"'));
    assert.ok(xlsxHtml.includes("2026-12-25"));
    assert.ok(xlsxHtml.includes("25.6%"));
    assert.ok(xlsxHtml.includes("?download=1"));

    // Excel ?download=1 returns exact original binary bytes
    const xlsxDl = await fetch(byName("stats.xlsx").download_url + "?download=1");
    assert.equal(xlsxDl.status, 200);
    assert.equal(xlsxDl.headers.get("content-type"), safeDownloadMime("stats.xlsx"));
    assert.match(xlsxDl.headers.get("content-disposition") || "", /^attachment;/);
    assert.deepEqual(Buffer.from(await xlsxDl.arrayBuffer()), xlsxBuf);

    // Excel via pickup code previews by default and ?download=1 downloads raw bytes
    const xlsxCode = byName("stats.xlsx").pickup_code.replace("-", "");
    const codePreview = await fetch(`${st.baseUrl}/c/${xlsxCode}`);
    assert.equal(codePreview.status, 200);
    const codeHtml = await codePreview.text();
    assert.ok(codeHtml.includes("玩家汇总"));
    assert.ok(codeHtml.includes(`/c/${xlsxCode}?download=1`));
    const codeDl = await fetch(`${st.baseUrl}/c/${xlsxCode}?download=1`);
    assert.deepEqual(Buffer.from(await codeDl.arrayBuffer()), xlsxBuf);

    // HEAD request on Excel preview returns 200 without body
    const headRes = await fetch(byName("stats.xlsx").download_url, { method: "HEAD" });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal((await headRes.text()).length, 0);

    // 3. CSV renders interactive preview table
    const csvView = await fetch(byName("roles.csv").download_url);
    assert.equal(csvView.status, 200);
    const csvHtml = await csvView.text();
    assert.ok(csvHtml.includes("战士") && csvHtml.includes("法师"));

    // 4. Markdown renders safe HTML reader and ?download=1 returns raw bytes
    const mdView = await fetch(byName("weekly.md").download_url);
    assert.equal(mdView.status, 200);
    const mdHtml = await mdView.text();
    assert.ok(mdHtml.includes("<h1>周报</h1>"));
    assert.ok(!mdHtml.includes("<script>bad()</script>"));
    const mdDl = await fetch(byName("weekly.md").download_url + "?download=1");
    assert.match(mdDl.headers.get("content-disposition") || "", /^attachment;/);
    assert.deepEqual(Buffer.from(await mdDl.arrayBuffer()), mdBuf);

    // 5. PDF opens inline; ?download=1 forces attachment
    const pdfView = await fetch(byName("manual.pdf").download_url);
    assert.equal(pdfView.headers.get("content-type"), "application/pdf");
    assert.match(pdfView.headers.get("content-disposition") || "", /^inline;/);
    const pdfDl = await fetch(byName("manual.pdf").download_url + "?download=1");
    assert.match(pdfDl.headers.get("content-disposition") || "", /^attachment;/);

    // 6. SVG opens inline with script-disabled sandbox CSP; ?download=1 forces octet-stream attachment
    const svgView = await fetch(byName("diagram.svg").download_url);
    assert.equal(svgView.headers.get("content-type"), "image/svg+xml");
    assert.match(svgView.headers.get("content-disposition") || "", /^inline;/);
    assert.equal(svgView.headers.get("content-security-policy"), "sandbox");
    const svgDl = await fetch(byName("diagram.svg").download_url + "?download=1");
    assert.equal(svgDl.headers.get("content-type"), "application/octet-stream");
    assert.match(svgDl.headers.get("content-disposition") || "", /^attachment;/);

    // 7. ZIP remains attachment-only even without ?download=1
    const zipRes = await fetch(byName("bundle.zip").download_url);
    assert.equal(zipRes.headers.get("content-type"), "application/zip");
    assert.match(zipRes.headers.get("content-disposition") || "", /^attachment;/);
    assert.deepEqual(Buffer.from(await zipRes.arrayBuffer()), zipBuf);

    // 8. Group portal renders both「查看」and「下载」for previewable files, and only「下载」for zip
    const portalHtml = await (await fetch(pub.group_portal_url)).text();
    assert.ok(portalHtml.includes(">查看</a>"));
    assert.ok(portalHtml.includes("?download=1"));
    assert.equal(byName("stats.xlsx").previewable, true);
    assert.equal(byName("bundle.zip").previewable, false);

    // 9. Cross-group isolation still rejects preview & ?download=1 from another group token
    const otherPortal = server.listGroupFiles({ botId: "bot1", groupOpenid: "grp-other" }).group_portal_url;
    const otherToken = new URL(otherPortal).pathname.split("/")[2];
    const crossPreview = await fetch(`${st.baseUrl}/g/${otherToken}/f/${byName("stats.xlsx").file_id}/stats.xlsx`);
    assert.equal(crossPreview.status, 404);
    const crossDl = await fetch(`${st.baseUrl}/g/${otherToken}/f/${byName("stats.xlsx").file_id}/stats.xlsx?download=1`);
    assert.equal(crossDl.status, 404);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("P1-1 Regression: adversarial repeated XML tags and Markdown brackets/delimiters run in linear O(N) time", () => {
  // 1. 60,000 repeated unclosed <rPh> in sharedStrings + unclosed <Relationship and <cellXfs>
  const evilXlsx = buildZip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="S1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/>` + "<Relationship ".repeat(20000) + `</Relationships>`,
    "xl/styles.xml": `<styleSheet>` + "<cellXfs>".repeat(20000) + `</styleSheet>`,
    "xl/sharedStrings.xml": `<sst><si>` + "<rPh>".repeat(60000) + `<t>ok</t></si></sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>`,
  });
  const t0 = performance.now();
  const res = parseSpreadsheetFile("redos.xlsx", evilXlsx);
  const xmlMs = performance.now() - t0;
  assert.ok(res.parsed, "valid workbook with adversarial XML should still parse cleanly");
  assert.ok(xmlMs < 1000, `adversarial XML parse took ${xmlMs.toFixed(1)}ms, expected < 1000ms`);

  // 2. 60,000 '[' and '*' and '~' in Markdown + quadratic link rescan patterns A & B
  const t1 = performance.now();
  renderMarkdownToSafeHtml("[".repeat(60000) + "\n" + "*".repeat(60000) + "\n" + "~".repeat(60000));
  const mdMs = performance.now() - t1;
  assert.ok(mdMs < 1000, `adversarial Markdown render took ${mdMs.toFixed(1)}ms, expected < 1000ms`);

  const modeA = "[a](".repeat(32000) + " ".repeat(32000) + ")";
  const tA = performance.now();
  renderMarkdownToSafeHtml(modeA);
  const modeAMs = performance.now() - tA;
  assert.ok(modeAMs < 300, `Markdown Mode A (160KB invalid links) took ${modeAMs.toFixed(1)}ms, expected < 300ms`);

  const modeB = "[".repeat(160000) + "]".repeat(160000) + "(x";
  const tB = performance.now();
  renderMarkdownToSafeHtml(modeB);
  const modeBMs = performance.now() - tB;
  assert.ok(modeBMs < 300, `Markdown Mode B (320KB nested brackets) took ${modeBMs.toFixed(1)}ms, expected < 300ms`);
});

test("P1-2 Regression: overlapping merges, giant shared strings, and sparse multi-sheet grids stay fast and bounded", () => {
  // 1. 5 sheets x 120 overlapping A1:CV2000 merges
  const mergesXml = `<mergeCells count="120">` + `<mergeCell ref="A1:CV2000"/>`.repeat(120) + `</mergeCells>`;
  const sheetXml = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Header</t></is></c></row></sheetData>${mergesXml}</worksheet>`;
  const mergeFiles = {
    "xl/workbook.xml": `<workbook><sheets>${Array.from({ length: 5 }, (_, i) => `<sheet name="S${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${Array.from({ length: 5 }, (_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  };
  for (let i = 1; i <= 5; i++) mergeFiles[`xl/worksheets/sheet${i}.xml`] = sheetXml;
  const mergeZip = buildZip(mergeFiles);
  const t0 = performance.now();
  const parsedMerges = parseXlsxBuffer(mergeZip);
  const htmlMerges = renderSpreadsheetPreviewPage({
    fileName: "merges.xlsx",
    bytes: mergeZip.length,
    expiresAt: null,
    now: Date.now(),
    downloadHref: "/c/TEST?download=1",
    parsed: parsedMerges,
  });
  const mergeMs = performance.now() - t0;
  assert.ok(mergeMs < 1000, `overlapping merges took ${mergeMs.toFixed(1)}ms, expected < 1000ms`);
  assert.ok(htmlMerges.length < 2 * 1024 * 1024);

  // 2. 200KB shared string referenced 20 times is clamped per cell
  const bigStr = "X".repeat(200000);
  const ssZip = buildZip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="Big" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>${bigStr}</t></si></sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${Array.from({ length: 20 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="s"><v>0</v></c></row>`).join("")}</sheetData></worksheet>`,
  });
  const parsedBig = parseXlsxBuffer(ssZip);
  assert.equal(parsedBig.sheets[0].rows[0][0].text.length, MAX_CELL_TEXT_CHARS + 1); // 4000 chars + ellipsis
  const htmlBig = renderSpreadsheetPreviewPage({
    fileName: "bigstr.xlsx",
    bytes: ssZip.length,
    expiresAt: null,
    now: Date.now(),
    downloadHref: "/c/TEST?download=1",
    parsed: parsedBig,
  });
  assert.ok(htmlBig.length < 256 * 1024, `expected compact HTML, got ${htmlBig.length}`);

  // 3. 10 sparse sheets with CV2000 cell obey total grid-slot cap (MAX_PREVIEW_TOTAL_CELLS)
  const sparseFiles = {
    "xl/workbook.xml": `<workbook><sheets>${Array.from({ length: 10 }, (_, i) => `<sheet name="Sp${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${Array.from({ length: 10 }, (_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  };
  for (let i = 1; i <= 10; i++) {
    sparseFiles[`xl/worksheets/sheet${i}.xml`] = `<worksheet><sheetData><row r="2000"><c r="CV2000" t="inlineStr"><is><t>far</t></is></c></row></sheetData></worksheet>`;
  }
  const parsedSparse = parseXlsxBuffer(buildZip(sparseFiles));
  const totalSlots = parsedSparse.sheets.reduce((sum, s) => sum + s.rows.length * s.colCount, 0);
  assert.ok(totalSlots <= MAX_PREVIEW_TOTAL_CELLS, `total grid slots ${totalSlots} exceeded ${MAX_PREVIEW_TOTAL_CELLS}`);
  assert.ok(parsedSparse.sheets.some(s => s.truncatedRows), "sparse overflow should flag truncatedRows");

  // 4. Low maxHtmlBytes cap triggers graceful fallback download card
  const overflowHtml = renderSpreadsheetPreviewPage({
    fileName: "cap.xlsx",
    bytes: ssZip.length,
    expiresAt: null,
    now: Date.now(),
    downloadHref: "/c/TEST?download=1",
    parsed: parsedBig,
    maxHtmlBytes: 256,
  });
  assert.ok(overflowHtml.includes("超过安全上限"));
  assert.ok(overflowHtml.includes("下载原文件"));

  // 5. Giant sheet name (200KB '<' chars) is clamped and never bypasses MAX_PREVIEW_HTML_BYTES
  const giantNameZip = buildZip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="${"&lt;".repeat(200000)}" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData/></worksheet>`,
  });
  const parsedGiantName = parseXlsxBuffer(giantNameZip);
  assert.ok(parsedGiantName.sheets[0].name.length <= 121, "sheet name must be clamped");
  const giantNameHtml = renderSpreadsheetPreviewPage({
    fileName: "giant-name.xlsx",
    bytes: giantNameZip.length,
    expiresAt: null,
    now: Date.now(),
    downloadHref: "/c/GN?download=1",
    parsed: parsedGiantName,
  });
  assert.ok(Buffer.byteLength(giantNameHtml, "utf8") < 64 * 1024, "clamped giant sheet name must produce small HTML");
});

test("P2 Regressions: namespaced OOXML, empty shared-string <v>, CSV single-comma row, Markdown URL emphasis, vertical merge groups, GBK HTML, and /favicon.ico", async () => {
  // P2-1 & P2-2: Namespaced OOXML (<x:...>) + empty <v></v> on t="s" cell + vertical merge group
  const nsXlsx = buildZip({
    "xl/workbook.xml": `<x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="命名空间表" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<x:sst><x:si><x:t>FIRST</x:t></x:si><x:si><x:t>第二项</x:t></x:si></x:sst>`,
    "xl/worksheets/sheet1.xml": `<x:worksheet><x:sheetData>
      <x:row r="1"><x:c r="A1" t="s"><x:v></x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c></x:row>
      <x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>合并组</x:t></x:is></x:c><x:c r="B2"><x:v>10</x:v></x:c></x:row>
      <x:row r="3"><x:c r="B3"><x:v>20</x:v></x:c></x:row>
    </x:sheetData><x:mergeCells count="1"><x:mergeCell ref="A2:A3"/></x:mergeCells></x:worksheet>`,
  });
  const parsedNs = parseXlsxBuffer(nsXlsx);
  assert.equal(parsedNs.sheets[0].name, "命名空间表");
  assert.equal(parsedNs.sheets[0].rows[0][0], null, "empty <v></v> on t=s must NOT resolve to sharedStrings[0]");
  assert.equal(parsedNs.sheets[0].rows[0][1].text, "第二项");
  const nsHtml = renderSpreadsheetPreviewPage({
    fileName: "ns.xlsx",
    bytes: nsXlsx.length,
    expiresAt: null,
    now: Date.now(),
    downloadHref: "/c/NS?download=1",
    parsed: parsedNs,
  });
  assert.ok(nsHtml.includes('data-mg="0"'), "vertical merge rows must be grouped with data-mg for filter alignment");
  assert.ok(nsHtml.includes('rowspan="2"'));

  // P2-3: CSV single-comma row must not drop or shift subsequent row, and narrow-then-wide obeys slot cap
  const csvSingleComma = parseDelimitedBuffer(Buffer.from("a,b\n,\n1,2\n", "utf8"), ",");
  assert.equal(csvSingleComma.sheets[0].rows.length, 3);
  assert.equal(csvSingleComma.sheets[0].rows[2][0]?.text, "1");
  assert.equal(csvSingleComma.sheets[0].rows[2][1]?.text, "2");

  const csvNarrowWide = parseDelimitedBuffer(Buffer.from("a,b\nc,d\n1,2,3,4,5,6,7\nx,y\n", "utf8"), ",", { maxTotalCells: 12 });
  assert.ok(
    csvNarrowWide.sheets[0].rows.length * csvNarrowWide.sheets[0].colCount <= 12,
    `narrow-then-wide CSV exceeded slot budget 12: ${csvNarrowWide.sheets[0].rows.length}x${csvNarrowWide.sheets[0].colCount}`,
  );
  assert.equal(csvNarrowWide.sheets[0].truncatedRows, true);

  // P2-5 & P2-2(R2): Markdown emphasis preserves link href and nests ***x*** properly
  const mdLinkHtml = renderMarkdownToSafeHtml("[**加粗链接**](https://a.com/**b**/~~c~~/*d*) 和 ***重点***");
  assert.ok(mdLinkHtml.includes('href="https://a.com/**b**/~~c~~/*d*"'));
  assert.ok(mdLinkHtml.includes("><strong>加粗链接</strong></a>"));
  assert.ok(mdLinkHtml.includes("<strong><em>重点</em></strong>"));

  // P2-8 & favicon: GBK HTML gets charset=gb18030 with exact raw bytes, and /favicon.ico returns 204
  const dir = mkTempDir();
  const server = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
  try {
    const st = await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [{ botId: "bot1", groupOpenid: "grp-gbk", label: "GBK群", allowed: true }],
    });
    const favRes = await fetch(`${st.baseUrl}/favicon.ico`);
    assert.equal(favRes.status, 204);

    // Raw GBK bytes: "<html><body>中文页面</body></html>"
    const gbkHtmlBuf = Buffer.concat([
      Buffer.from("<html><body>", "ascii"),
      Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xd2, 0xb3, 0xc3, 0xe6]),
      Buffer.from("</body></html>", "ascii"),
    ]);
    const pub = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "grp-gbk",
      items: [{ buffer: gbkHtmlBuf, fileName: "gbk.html", sha256: sha256(gbkHtmlBuf) }],
    });
    const res = await fetch(pub.files[0].download_url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "text/html; charset=gb18030");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), gbkHtmlBuf);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
