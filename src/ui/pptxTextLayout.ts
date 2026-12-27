import { unzipSync } from "fflate";

export const EMU_PER_PX = 914400 / 96;
export const DEFAULT_HORIZONTAL_INSET_EMU = 91440;
export const DEFAULT_VERTICAL_INSET_EMU = 45720;
export const PPTXJS_FONT_SIZE_FACTOR = 4 / 3.2;
export const POWERPOINT_FONT_SIZE_FACTOR = 96 / 72;
export const FONT_SIZE_CORRECTION = POWERPOINT_FONT_SIZE_FACTOR / PPTXJS_FONT_SIZE_FACTOR;

export type TextBoxInsets = { left: number; right: number; top: number; bottom: number };

export type TextBoxLayout = {
  shapeId: string;
  insets: TextBoxInsets;
  wrap: "square" | "none";
};

export type SlideTextLayouts = TextBoxLayout[];

const FIXED_ATTR = "data-pptx-text-layout";

function decodeXml(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp("\\s" + name.replace(":", "\\:") + "\\s*=\\s*\"([^\"]*)\"").exec(tag);
  return match ? match[1] : null;
}

function relationships(xml: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!xml) return map;
  for (const match of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(match[0], "Id");
    const target = attr(match[0], "Target");
    if (id && target) map.set(id, target);
  }
  return map;
}

function resolveTarget(base: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").slice(0, -1);
  for (const piece of target.split("/")) {
    if (piece === "..") parts.pop();
    else if (piece !== "." && piece !== "") parts.push(piece);
  }
  return parts.join("/");
}

function relsPathFor(part: string): string {
  const pieces = part.split("/");
  const file = pieces.pop() ?? "";
  return [...pieces, "_rels", file + ".rels"].join("/");
}

type BodyProps = {
  lIns?: number;
  rIns?: number;
  tIns?: number;
  bIns?: number;
  wrap?: "square" | "none";
};

type ShapeInfo = {
  id: string;
  placeholder: { type: string; idx: string } | null;
  body: BodyProps | null;
  hasTextBody: boolean;
};

function parseBodyProps(shapeXml: string): BodyProps | null {
  const match = /<a:bodyPr\b([^>]*)/.exec(shapeXml);
  if (!match) return null;
  const tag = match[1];
  const props: BodyProps = {};
  for (const key of ["lIns", "rIns", "tIns", "bIns"] as const) {
    const raw = attr(tag, key);
    if (raw !== null && Number.isFinite(Number.parseInt(raw, 10))) props[key] = Number.parseInt(raw, 10);
  }
  const wrap = attr(tag, "wrap");
  if (wrap === "none") props.wrap = "none";
  else if (wrap === "square") props.wrap = "square";
  return props;
}

function parseShapes(xml: string): ShapeInfo[] {
  const shapes: ShapeInfo[] = [];
  for (const match of xml.matchAll(/<p:(sp|cxnSp)\b[\s\S]*?<\/p:\1>/g)) {
    const block = match[0];
    const cNvPr = /<p:cNvPr\b[^>]*>/.exec(block);
    const id = cNvPr ? attr(cNvPr[0], "id") : null;
    if (!id) continue;
    const ph = /<p:ph\b[^>]*>/.exec(block);
    const placeholder = ph
      ? { type: attr(ph[0], "type") ?? "body", idx: attr(ph[0], "idx") ?? "0" }
      : null;
    shapes.push({
      id,
      placeholder,
      body: parseBodyProps(block),
      hasTextBody: /<p:txBody\b/.test(block),
    });
  }
  return shapes;
}

function findPlaceholder(shapes: ShapeInfo[], placeholder: { type: string; idx: string }): ShapeInfo | null {
  const sameIdx = shapes.find((shape) => shape.placeholder && shape.placeholder.idx === placeholder.idx && shape.placeholder.type === placeholder.type);
  if (sameIdx) return sameIdx;
  const byIdx = shapes.find((shape) => shape.placeholder && shape.placeholder.idx === placeholder.idx && placeholder.idx !== "0");
  if (byIdx) return byIdx;
  const normalize = (type: string) => (type === "ctrTitle" ? "title" : type);
  return shapes.find((shape) => shape.placeholder && normalize(shape.placeholder.type) === normalize(placeholder.type)) ?? null;
}

function inheritedValue<K extends keyof BodyProps>(
  key: K,
  chain: Array<BodyProps | null>,
): BodyProps[K] | undefined {
  for (const props of chain) {
    if (props && props[key] !== undefined) return props[key];
  }
  return undefined;
}

export function resolveTextBoxLayout(
  shape: ShapeInfo,
  layoutShapes: ShapeInfo[],
  masterShapes: ShapeInfo[],
): TextBoxLayout {
  const chain: Array<BodyProps | null> = [shape.body];
  if (shape.placeholder) {
    const layoutShape = findPlaceholder(layoutShapes, shape.placeholder);
    if (layoutShape) {
      chain.push(layoutShape.body);
      const masterShape = findPlaceholder(masterShapes, layoutShape.placeholder ?? shape.placeholder);
      if (masterShape) chain.push(masterShape.body);
    } else {
      const masterShape = findPlaceholder(masterShapes, shape.placeholder);
      if (masterShape) chain.push(masterShape.body);
    }
  }
  const left = inheritedValue("lIns", chain) ?? DEFAULT_HORIZONTAL_INSET_EMU;
  const right = inheritedValue("rIns", chain) ?? DEFAULT_HORIZONTAL_INSET_EMU;
  const top = inheritedValue("tIns", chain) ?? DEFAULT_VERTICAL_INSET_EMU;
  const bottom = inheritedValue("bIns", chain) ?? DEFAULT_VERTICAL_INSET_EMU;
  const wrap = inheritedValue("wrap", chain) ?? "square";
  return {
    shapeId: shape.id,
    insets: {
      left: left / EMU_PER_PX,
      right: right / EMU_PER_PX,
      top: top / EMU_PER_PX,
      bottom: bottom / EMU_PER_PX,
    },
    wrap,
  };
}

export function readPptxTextLayouts(bytes: Uint8Array): SlideTextLayouts[] {
  try {
    const entries = unzipSync(bytes);
    const text = (name: string) => (entries[name] ? decodeXml(entries[name]) : undefined);
    const presentation = text("ppt/presentation.xml");
    if (!presentation) return [];
    const presentationRels = relationships(text("ppt/_rels/presentation.xml.rels"));
    const slideParts: string[] = [];
    const list = /<p:sldIdLst\b[\s\S]*?<\/p:sldIdLst>/.exec(presentation)?.[0] ?? "";
    for (const match of list.matchAll(/<p:sldId\b[^>]*>/g)) {
      const relId = attr(match[0], "r:id");
      const target = relId ? presentationRels.get(relId) : undefined;
      if (target) slideParts.push(resolveTarget("ppt/presentation.xml", target));
    }
    return slideParts.map((slidePart) => {
      const slideXml = text(slidePart);
      if (!slideXml) return [];
      const slideRels = relationships(text(relsPathFor(slidePart)));
      let layoutShapes: ShapeInfo[] = [];
      let masterShapes: ShapeInfo[] = [];
      for (const target of slideRels.values()) {
        if (!/slideLayout\d*\.xml$/.test(target)) continue;
        const layoutPart = resolveTarget(slidePart, target);
        const layoutXml = text(layoutPart);
        if (layoutXml) layoutShapes = parseShapes(layoutXml);
        const layoutRels = relationships(text(relsPathFor(layoutPart)));
        for (const masterTarget of layoutRels.values()) {
          if (!/slideMaster\d*\.xml$/.test(masterTarget)) continue;
          const masterXml = text(resolveTarget(layoutPart, masterTarget));
          if (masterXml) masterShapes = parseShapes(masterXml);
        }
      }
      return parseShapes(slideXml)
        .filter((shape) => shape.hasTextBody)
        .map((shape) => resolveTextBoxLayout(shape, layoutShapes, masterShapes));
    });
  } catch {
    return [];
  }
}

function scaleFontSizes(root: HTMLElement, factor: number) {
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];
  for (const element of elements) {
    const size = element.style.fontSize;
    if (!size || !size.endsWith("px")) continue;
    const value = Number.parseFloat(size);
    if (!Number.isFinite(value) || value <= 0) continue;
    element.style.fontSize = (value * factor).toFixed(3) + "px";
  }
}

function shrinkParagraphWidths(block: HTMLElement, delta: number) {
  if (delta === 0) return;
  for (const paragraph of Array.from(block.querySelectorAll<HTMLElement>(":scope > .slide-prgrph"))) {
    const targets = [paragraph, ...Array.from(paragraph.children) as HTMLElement[]];
    for (const target of targets) {
      const width = target.style.width;
      if (!width || !width.endsWith("px")) continue;
      const value = Number.parseFloat(width);
      if (!Number.isFinite(value)) continue;
      target.style.width = Math.max(0, value - delta).toFixed(3) + "px";
    }
  }
}

function restoreRegularWeight(slide: HTMLElement) {
  slide.querySelectorAll<HTMLElement>(".text-block").forEach((span) => {
    if (span.style.fontWeight === "inherit" && getComputedStyle(span).fontWeight === "100") {
      span.style.fontWeight = "400";
    }
  });
}

function applyTextBoxLayout(block: HTMLElement, layout: TextBoxLayout | undefined) {
  const insets = layout?.insets ?? {
    left: DEFAULT_HORIZONTAL_INSET_EMU / EMU_PER_PX,
    right: DEFAULT_HORIZONTAL_INSET_EMU / EMU_PER_PX,
    top: DEFAULT_VERTICAL_INSET_EMU / EMU_PER_PX,
    bottom: DEFAULT_VERTICAL_INSET_EMU / EMU_PER_PX,
  };
  const wrap = layout?.wrap ?? "square";
  block.style.boxSizing = "border-box";
  block.style.paddingLeft = insets.left.toFixed(3) + "px";
  block.style.paddingRight = insets.right.toFixed(3) + "px";
  block.style.paddingTop = insets.top.toFixed(3) + "px";
  block.style.paddingBottom = insets.bottom.toFixed(3) + "px";
  shrinkParagraphWidths(block, insets.left + insets.right);
  if (wrap === "none") {
    block.setAttribute("data-pptx-wrap", "none");
    block.querySelectorAll<HTMLElement>(".text-block").forEach((span) => {
      span.style.whiteSpace = "pre";
    });
    block.querySelectorAll<HTMLElement>(".slide-prgrph > div").forEach((line) => {
      line.style.overflowWrap = "normal";
      line.style.wordWrap = "normal";
    });
  } else {
    block.setAttribute("data-pptx-wrap", "square");
    block.querySelectorAll<HTMLElement>(".text-block").forEach((span) => {
      span.style.whiteSpace = "pre-wrap";
    });
    block.querySelectorAll<HTMLElement>(".slide-prgrph > div").forEach((line) => {
      line.style.overflowWrap = "break-word";
    });
  }
}

function contentBox(block: HTMLElement) {
  const rect = block.getBoundingClientRect();
  const scale = block.offsetWidth > 0 ? rect.width / block.offsetWidth : 1;
  const left = rect.left + (block.clientLeft + Number.parseFloat(getComputedStyle(block).paddingLeft || "0")) * scale;
  const right = rect.right - (Number.parseFloat(getComputedStyle(block).paddingRight || "0")) * scale;
  return { left, right, scale };
}

function widestLineOverflow(block: HTMLElement): number {
  const { left, right } = contentBox(block);
  let overflow = 0;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (!node.textContent || !node.textContent.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width <= 0) continue;
      overflow = Math.max(overflow, rect.right - right, left - rect.left);
    }
  }
  return overflow;
}

function fitHorizontalOverflow(block: HTMLElement) {
  if (block.getAttribute("data-pptx-wrap") === "none") return;
  const { left, right } = contentBox(block);
  const available = right - left;
  if (!(available > 0)) return;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const overflow = widestLineOverflow(block);
    if (overflow <= 0.75) return;
    const factor = Math.max(0.5, Math.min(0.99, (available - 0.5) / (available + overflow)));
    scaleFontSizes(block, factor);
  }
}

function slideElements(root: ParentNode): HTMLElement[] {
  const wraps = Array.from(root.querySelectorAll<HTMLElement>(".pptxjs-slide-wrap"));
  if (wraps.length > 0) {
    return wraps.map((wrap) => wrap.querySelector<HTMLElement>(".slide")).filter((slide): slide is HTMLElement => Boolean(slide));
  }
  return Array.from(root.querySelectorAll<HTMLElement>(".slide"));
}

export function applyPowerPointTextLayout(root: ParentNode | null, layouts: SlideTextLayouts[]) {
  if (!root) return;
  const slides = slideElements(root);
  slides.forEach((slide, index) => {
    if (slide.getAttribute(FIXED_ATTR) === "done") return;
    scaleFontSizes(slide, FONT_SIZE_CORRECTION);
    restoreRegularWeight(slide);
    const slideLayouts = layouts[index] ?? [];
    const byId = new Map(slideLayouts.map((layout) => [layout.shapeId, layout]));
    slide.querySelectorAll<HTMLElement>("div.block").forEach((block) => {
      if (!block.querySelector(".slide-prgrph")) return;
      const shapeId = block.getAttribute("_id");
      const layout = shapeId ? byId.get(shapeId) : undefined;
      if (shapeId && slideLayouts.length > 0 && !layout) return;
      applyTextBoxLayout(block, layout);
    });
    slide.setAttribute(FIXED_ATTR, "done");
    slide.querySelectorAll<HTMLElement>("div.block").forEach((block) => {
      if (!block.querySelector(".slide-prgrph")) return;
      fitHorizontalOverflow(block);
    });
  });
}
