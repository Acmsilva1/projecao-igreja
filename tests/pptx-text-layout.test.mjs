import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { zipSync, strToU8 } from "fflate";
import {
  DEFAULT_HORIZONTAL_INSET_EMU,
  DEFAULT_VERTICAL_INSET_EMU,
  EMU_PER_PX,
  FONT_SIZE_CORRECTION,
  readPptxTextLayouts,
} from "../src/ui/pptxTextLayout.ts";

function deck(slideBody, layoutBody = "", masterBody = "") {
  const files = {
    "ppt/presentation.xml": strToU8('<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>'),
    "ppt/_rels/presentation.xml.rels": strToU8('<Relationships><Relationship Id="rId2" Target="slides/slide1.xml"/></Relationships>'),
    "ppt/slides/slide1.xml": strToU8('<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>' + slideBody + '</p:spTree></p:cSld></p:sld>'),
    "ppt/slides/_rels/slide1.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="../slideLayouts/slideLayout1.xml"/></Relationships>'),
    "ppt/slideLayouts/slideLayout1.xml": strToU8('<p:sldLayout xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>' + layoutBody + '</p:spTree></p:cSld></p:sldLayout>'),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="../slideMasters/slideMaster1.xml"/></Relationships>'),
    "ppt/slideMasters/slideMaster1.xml": strToU8('<p:sldMaster xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>' + masterBody + '</p:spTree></p:cSld></p:sldMaster>'),
  };
  return zipSync(files);
}

const shape = (id, bodyPr, ph = "") =>
  '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="s"/><p:cNvSpPr/>' + ph + '</p:nvSpPr><p:spPr/><p:txBody>' + bodyPr + '<a:p/></p:txBody></p:sp>';

test("caixa sem margens declaradas usa as margens padrao do PowerPoint", () => {
  const layouts = readPptxTextLayouts(deck(shape("4", '<a:bodyPr wrap="square"><a:spAutoFit/></a:bodyPr>')));
  assert.equal(layouts.length, 1);
  const box = layouts[0].find((item) => item.shapeId === "4");
  assert.ok(box);
  assert.equal(box.wrap, "square");
  assert.ok(Math.abs(box.insets.left - DEFAULT_HORIZONTAL_INSET_EMU / EMU_PER_PX) < 0.001);
  assert.ok(Math.abs(box.insets.right - 9.6) < 0.001);
  assert.ok(Math.abs(box.insets.top - DEFAULT_VERTICAL_INSET_EMU / EMU_PER_PX) < 0.001);
  assert.ok(Math.abs(box.insets.bottom - 4.8) < 0.001);
});

test("margens explicitas e wrap none sao respeitados", () => {
  const layouts = readPptxTextLayouts(deck(
    shape("9", '<a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"/>')
    + shape("8", '<a:bodyPr wrap="none" lIns="91425" rIns="91425" tIns="45700" bIns="45700"/>'),
  ));
  const zero = layouts[0].find((item) => item.shapeId === "9");
  const none = layouts[0].find((item) => item.shapeId === "8");
  assert.deepEqual(zero.insets, { left: 0, right: 0, top: 0, bottom: 0 });
  assert.equal(none.wrap, "none");
  assert.ok(Math.abs(none.insets.left - 91425 / EMU_PER_PX) < 0.001);
});

test("placeholder herda margens do slide mestre quando nao declara as suas", () => {
  const layouts = readPptxTextLayouts(deck(
    shape("2", "", '<p:nvPr><p:ph type="title"/></p:nvPr>'),
    shape("2", "<a:bodyPr/>", '<p:nvPr><p:ph type="title"/></p:nvPr>'),
    shape("2", '<a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"/>', '<p:nvPr><p:ph type="title"/></p:nvPr>'),
  ));
  const title = layouts[0].find((item) => item.shapeId === "2");
  assert.deepEqual(title.insets, { left: 0, right: 0, top: 0, bottom: 0 });
});

test("correcao de fonte converte o fator 4/3.2 do pptxjs para 96/72 do PowerPoint", () => {
  assert.ok(Math.abs(FONT_SIZE_CORRECTION - (96 / 72) / (4 / 3.2)) < 1e-9);
  assert.ok(Math.abs(34 * (4 / 3.2) * FONT_SIZE_CORRECTION - 34 * (96 / 72)) < 1e-6);
});

test("arquivo invalido nao quebra a leitura das caixas de texto", () => {
  assert.deepEqual(readPptxTextLayouts(new Uint8Array([1, 2, 3])), []);
});

test("slide real da Escola Biblica usa margem padrao na caixa do tema", { skip: !fs.existsSync("/workspace/projecao-igreja-work/ste94/gratidao.pptx") }, () => {
  const bytes = new Uint8Array(fs.readFileSync("/workspace/projecao-igreja-work/ste94/gratidao.pptx"));
  const layouts = readPptxTextLayouts(bytes);
  assert.equal(layouts.length, 4);
  const theme = layouts[0].find((item) => item.shapeId === "4");
  const title = layouts[0].find((item) => item.shapeId === "9");
  assert.ok(Math.abs(theme.insets.left - 9.6) < 0.01);
  assert.deepEqual(title.insets, { left: 0, right: 0, top: 0, bottom: 0 });
});
