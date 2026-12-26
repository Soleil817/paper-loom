"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  describeError,
  getPage,
  pageCropUrl,
  pageImageUrl,
  translate,
  TRANSLATE_LANGUAGES,
  type PageInfo,
  type Block,
  type CitationMention,
  type ReferenceEntry,
  type TranslateLang,
  type TranslatedParagraph,
} from "@/lib/api";
import { bboxToPercent, clamp, displayBlockLabel, truncate } from "@/lib/format";
import { Chip, ErrorNotice, Spinner } from "../ui";

export interface ScrollTarget {
  key: number;
  page: number;
  /** 目标 y 坐标（PDF pt，原点左上） */
  y: number;
}

export interface HighlightTarget {
  page: number;
  bbox: number[];
}

const OVERLAY_TYPES = new Set([
  "heading",
  "paragraph",
  "abstract",
  "formula",
  "table",
  "figure",
  "caption",
  "reference",
  "footer",
]);

const DPI_OPTIONS = [110, 150, 200, 300];

/** 正文里的裸域名（无协议头），需自动补 https:// 才能打开。 */
const BARE_URL_RE =
  /\b(?:www\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|org|io|ai|net|edu|cn|dev|app|ms)\b(?:\/[^\s<>"')\]]*)?/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** 图表/表格类命中区后绘制、叠在正文之上。 */
function isVisualBlock(type: string): boolean {
  return type === "figure" || type === "table";
}

const MERGE_CAPTION_RE =
  /^(?:fig(?:ure)?\.?|table|图|表)\s*\.?\s*[0-9IVXLC]+\s*[:.\-–—]/i;
const MERGE_CAPTION_MAX_CHARS = 700;
const CAPTION_PAD = 2;
const FIGURE_PAD = 4;

/** 严格图注：Figure/Table + 编号 + 冒号/句点/破折号，排除「Figure 9.9 shows…」这类正文。 */
function isMergeCaption(block: Block): boolean {
  if (block.type === "figure" || block.type === "table") return false;
  const text = (block.text || "").trim();
  return (
    text.length > 0 && text.length <= MERGE_CAPTION_MAX_CHARS && MERGE_CAPTION_RE.test(text)
  );
}

function overlapRatio(blockBox: number[], region: number[]): number {
  const bw = blockBox[2] - blockBox[0];
  const bh = blockBox[3] - blockBox[1];
  if (bw <= 0 || bh <= 0) return 0;
  const iw = Math.min(blockBox[2], region[2]) - Math.max(blockBox[0], region[0]);
  const ih = Math.min(blockBox[3], region[3]) - Math.max(blockBox[1], region[1]);
  if (iw <= 0 || ih <= 0) return 0;
  return (iw * ih) / (bw * bh);
}

/** 两个矩形在间距 ≤gap 内（含重叠）即视为同一张图的子图/部件。 */
function boxesWithin(a: number[], b: number[], gap: number): boolean {
  return (
    a[0] - gap <= b[2] &&
    b[0] - gap <= a[2] &&
    a[1] - gap <= b[3] &&
    b[1] - gap <= a[3]
  );
}

interface AutoFigure {
  key: string;
  bbox: [number, number, number, number];
  memberIds: Set<string>;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * 基于后端矢量图元/图片聚类（drawing_regions）生成完整的「图/表」块：
 * - 图形簇若邻近图注，则与图注（含多行完整图注）合成一个整块，点击图内任意位置
 *   都裁剪完整图形 + 图注（类似 Figure 6.2 / Figure 4.2 / Figure 3.5）；
 * - 无图注的独立示意图（如 Example 6.4 的状态转移图）按簇自身范围裁剪；
 * - 区域内散落的标签、碎片段落、旧的局部 figure/table 块全部由整块接管，
 *   其余正文块不受影响。
 */
function detectAutoFigures(info: PageInfo): AutoFigure[] {
  const { width, height, blocks } = info;
  const rawRegions = info.drawing_regions;
  if (!rawRegions || rawRegions.length === 0) return [];
  const regions = rawRegions
    .filter((r) => Array.isArray(r) && r.length >= 4)
    .map((r) => [r[0], r[1], r[2], r[3]] as [number, number, number, number]);
  if (regions.length === 0) return [];
  const captions = blocks.filter((b) => b.bbox.length >= 4 && isMergeCaption(b));

  interface Group {
    clusters: [number, number, number, number][];
    caption: Block | null;
  }
  const groups: Group[] = [];
  const usedRegions = new Set<number>();
  for (const caption of captions) {
    const [cx0, cy0, cx1, cy1] = caption.bbox;
    const matched: number[] = [];
    regions.forEach((r, idx) => {
      if (usedRegions.has(idx)) return;
      // 图注需与图形横向相交（允许轻微错位）
      if (Math.min(cx1, r[2]) - Math.max(cx0, r[0]) <= 0) return;
      const above = cy0 - r[3]; // 图注在图形下方
      const below = r[1] - cy1; // 图注在图形上方（常见于表格）
      if ((above >= -4 && above <= 48) || (below >= -4 && below <= 48)) matched.push(idx);
    });
    if (matched.length === 0) continue;
    matched.forEach((idx) => usedRegions.add(idx));
    groups.push({ clusters: matched.map((idx) => regions[idx]), caption });
  }
  // 子图/分块归并：把同一图注附近未单独配到图注的子图簇并入（如 2×2 多子图、带侧边色标的大图）
  const SUBFIGURE_GAP = 44;
  for (const group of groups) {
    if (!group.caption) continue;
    let changed = true;
    while (changed) {
      changed = false;
      regions.forEach((r, idx) => {
        if (usedRegions.has(idx)) return;
        if (!group.clusters.some((c) => boxesWithin(c, r, SUBFIGURE_GAP))) return;
        group.clusters.push(r);
        usedRegions.add(idx);
        changed = true;
      });
    }
  }
  regions.forEach((r, idx) => {
    if (!usedRegions.has(idx)) groups.push({ clusters: [r], caption: null });
  });

  const out: AutoFigure[] = [];
  for (const group of groups) {
    let bx0 = Math.min(...group.clusters.map((r) => r[0]));
    let by0 = Math.min(...group.clusters.map((r) => r[1]));
    let bx1 = Math.max(...group.clusters.map((r) => r[2]));
    let by1 = Math.max(...group.clusters.map((r) => r[3]));
    if (group.caption) {
      const [cx0, cy0, cx1, cy1] = group.caption.bbox;
      bx0 = Math.min(bx0, cx0);
      by0 = Math.min(by0, cy0);
      bx1 = Math.max(bx1, cx1);
      by1 = Math.max(by1, cy1);
    }
    const pad = group.caption ? CAPTION_PAD : FIGURE_PAD;
    const bbox: [number, number, number, number] = [
      round2(Math.max(0, bx0 - pad)),
      round2(Math.max(0, by0 - pad)),
      round2(Math.min(width, bx1 + pad)),
      round2(Math.min(height, by1 + pad)),
    ];
    if (bbox[2] - bbox[0] < 24 || bbox[3] - bbox[1] < 18) continue;
    const memberIds = new Set<string>();
    for (const b of blocks) {
      if (b.bbox.length < 4) continue;
      if (group.caption && b.id === group.caption.id) {
        memberIds.add(b.id);
        continue;
      }
      const ratio = overlapRatio(b.bbox, bbox);
      // 图形内的标签/污染碎片块（≥50% 落入）与旧局部 figure/table 块由整图块接管
      if (ratio >= 0.5) {
        memberIds.add(b.id);
      } else if ((b.type === "figure" || b.type === "table") && ratio >= 0.3) {
        memberIds.add(b.id);
      }
    }
    out.push({
      key: `auto-${
        group.caption
          ? group.caption.id
          : group.clusters
              .map((r) => `${Math.round(r[0])}-${Math.round(r[1])}`)
              .join("_")
      }`,
      bbox,
      memberIds,
    });
  }
  return out;
}

/**
 * PDF 阅读区：页面图片 + bbox 覆盖层。
 * bbox 为 PDF 点坐标（原点左上），用 page.width / height 换算成百分比绝对定位，
 * 因此缩放、换 DPI 都不会破坏对齐。
 */
export default function PdfViewer({
  paperId,
  page,
  pageCount,
  highlight,
  scrollTarget,
  citations = [],
  onOpenCitation,
  referenceFor,
  onShowReferencePanel,
  onPageChange,
  onClearHighlight,
}: {
  paperId: string;
  page: number;
  pageCount: number;
  highlight: HighlightTarget | null;
  scrollTarget: ScrollTarget | null;
  /** 当前论文的正文引用锚点（跨页传入，组件内按页过滤） */
  citations?: CitationMention[];
  onOpenCitation?: (mention: CitationMention) => void;
  /** 按引用 key 查参考文献条目，用于点击后就地预览 */
  referenceFor?: (key: string) => ReferenceEntry | null;
  onShowReferencePanel?: (key: string) => void;
  onPageChange: (page: number) => void;
  onClearHighlight: () => void;
}) {
  const [info, setInfo] = useState<PageInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [imgReady, setImgReady] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [dpi, setDpi] = useState(150);
  const [bilingual, setBilingual] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [viewMode, setViewMode] = useState<"image" | "text">("image");
  const [draftPage, setDraftPage] = useState(String(page));
  const [hovered, setHovered] = useState<{ type: string; text: string } | null>(null);
  const [citeCard, setCiteCard] = useState<
    { key: string; left: string; top: string; height: string; above: boolean } | null
  >(null);

  const [translations, setTranslations] = useState<Record<string, TranslatedParagraph[]>>({});
  const [translateMeta, setTranslateMeta] = useState<
    Record<string, { mode: string; target: TranslateLang; source: string }>
  >({});
  const [targetLang, setTargetLang] = useState<TranslateLang>("zh");
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [lens, setLens] = useState<{ id: string; type: string; bbox: number[]; label: string } | null>(null);
  const [lensZoom, setLensZoom] = useState(1.6);
  const [lensAxis, setLensAxis] = useState<"y" | "x">("y");
  const [lensPos, setLensPos] = useState<{ x: number; y: number } | null>(null);
  const [lensSize, setLensSize] = useState({ w: 360, h: 250 });
  const [lensFullPage, setLensFullPage] = useState(false);

  // 记住上次选择的目标语言（仅浏览器端）
  useEffect(() => {
    const saved = window.localStorage.getItem("paperloom.translateLang");
    if (saved && TRANSLATE_LANGUAGES.some((item) => item.code === saved)) {
      setTargetLang(saved as TranslateLang);
    }
  }, []);

  const primaryRef = useRef<HTMLDivElement | null>(null);
  const translationRef = useRef<HTMLDivElement | null>(null);
  const lensScrollRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const syncingRef = useRef(false);

  useEffect(() => {
    setDraftPage(String(page));
  }, [page]);

  // 页面结构化数据（尺寸 + 文本块 bbox）
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setImgReady(false);
    setHovered(null);
    // 换页瞬间清空上一页的 bbox，避免覆盖层短暂错位
    setInfo((prev) => (prev && prev.page === page ? prev : null));
    void (async () => {
      try {
        const data = await getPage(paperId, page);
        if (alive) setInfo(data);
      } catch (err) {
        if (alive) {
          setInfo(null);
          setError(describeError(err));
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [paperId, page]);

  // 双语：按「语言 + 页」拉取译文（后端按语言落盘缓存，同段不重复计费）
  const translationKey = `${targetLang}:${page}`;
  useEffect(() => {
    if (!bilingual || translations[translationKey]) return;
    let alive = true;
    setTranslating(true);
    setTranslateError(null);
    void (async () => {
      try {
        const result = await translate(paperId, page, page, targetLang);
        if (!alive) return;
        setTranslations((prev) => ({ ...prev, [translationKey]: result.paragraphs }));
        setTranslateMeta((prev) => ({
          ...prev,
          [translationKey]: {
            mode: result.mode,
            target: result.target_lang,
            source: result.source_lang,
          },
        }));
      } catch (err) {
        if (alive) setTranslateError(describeError(err));
      } finally {
        if (alive) setTranslating(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [bilingual, page, paperId, translationKey, translations, targetLang]);

  // 局部放大镜：Esc 关闭
  useEffect(() => {
    if (!lens) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLens(null);
        setLensFullPage(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lens]);

  // 容器变窄（折叠侧栏、窗口缩放）时把浮窗尺寸与位置收回可视区，避免溢出遮挡正文
  useEffect(() => {
    if (!lens) return;
    const root = viewerRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const rect = root.getBoundingClientRect();
      setLensSize((prev) => {
        const w = Math.min(prev.w, Math.max(240, rect.width - 24));
        const h = Math.min(prev.h, Math.max(180, rect.height - 80));
        return w === prev.w && h === prev.h ? prev : { w, h };
      });
      setLensPos((prev) => {
        if (!prev) return prev;
        const x = clamp(prev.x, 0, Math.max(0, rect.width - lensSize.w));
        const y = clamp(prev.y, 0, Math.max(0, rect.height - lensSize.h));
        return x === prev.x && y === prev.y ? prev : { x, y };
      });
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [lens, lensSize.w, lensSize.h]);

  // 打开新块时回到块首；整页模式自动滚动定位到点击块（rAF 重试等图加载/布局完成）
  useEffect(() => {
    const el = lensScrollRef.current;
    if (!el || !lens) return;
    if (!lensFullPage) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
      return;
    }
    const scrollToBlock = () => {
      const img = el.querySelector("img");
      if (!img || !info || info.height <= 0) return false;
      const renderedH = img.clientHeight;
      if (renderedH <= 0) return false;
      const [, cy0, , cy1] = lens.bbox;
      const blockCenter = (cy0 + cy1) / 2 / info.height;
      const target = blockCenter * renderedH - el.clientHeight / 2;
      el.scrollTop = Math.max(0, Math.min(target, renderedH - el.clientHeight));
      return true;
    };
    let attempts = 0;
    const tryScroll = () => {
      if (scrollToBlock() || attempts++ > 30) return;
      requestAnimationFrame(tryScroll);
    };
    requestAnimationFrame(tryScroll);
  }, [lens, lensFullPage, info]);

  // 左右模式下把纵向滚轮转成横向滚动（原生监听才能 preventDefault）
  useEffect(() => {
    const el = lensScrollRef.current;
    if (!el || !lens || lensAxis !== "x") return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      el.scrollLeft += event.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [lens, lensAxis]);

  // 翻页后回到页首
  useEffect(() => {
    setLens(null);
    setLensFullPage(false);
    primaryRef.current?.scrollTo({ top: 0 });
    translationRef.current?.scrollTo({ top: 0 });
  }, [page]);


  // 大纲 / 来源跳转：把页面滚动到目标 y
  useEffect(() => {
    if (!scrollTarget || scrollTarget.page !== page || !info || !imgReady) return;
    const container = primaryRef.current;
    if (!container) return;
    const ratio = clamp(scrollTarget.y / info.height, 0, 1);
    const max = Math.max(container.scrollHeight - container.clientHeight, 0);
    const top = clamp(ratio * container.scrollHeight - container.clientHeight * 0.16, 0, max);
    container.scrollTo({ top });
  }, [scrollTarget, page, info, imgReady, bilingual]);

  const commitPage = useCallback(
    (raw: string) => {
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isFinite(parsed)) {
        setDraftPage(String(page));
        return;
      }
      const next = clamp(parsed, 1, Math.max(pageCount, 1));
      setDraftPage(String(next));
      if (next !== page) onPageChange(next);
    },
    [onPageChange, page, pageCount]
  );

  const syncScroll = useCallback((from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (!from || !to || syncingRef.current) return;
    const fromMax = from.scrollHeight - from.clientHeight;
    const toMax = to.scrollHeight - to.clientHeight;
    const ratio = fromMax > 0 ? from.scrollTop / fromMax : 0;
    syncingRef.current = true;
    to.scrollTop = ratio * Math.max(toMax, 0);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        syncingRef.current = false;
      });
    });
  }, []);

  const imageUrl = pageImageUrl(paperId, page, dpi);
  const paragraphs = translations[translationKey] ?? [];
  const meta = translateMeta[translationKey];
  const autoSwitched = Boolean(meta && meta.target !== targetLang);
  // 正文里的 URL / 邮箱 / 裸域名不是文本层链接，这里按块定位生成可点徽标
  const blockLinks = useMemo(() => {
    const rows: { style: { left: string; top: string; height: string }; links: { href: string; label: string }[] }[] = [];
    if (!info) return rows;
    for (const block of info.blocks) {
      if (!["paragraph", "abstract", "caption", "footer"].includes(block.type)) continue;
      const found: { href: string; label: string }[] = [];
      const seen = new Set<string>();
      const add = (href: string, label: string) => {
        if (found.length >= 3 || seen.has(href)) return;
        seen.add(href);
        found.push({ href, label });
      };
      for (const raw of block.text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []) {
        const url = raw.replace(/[.,;]$/, "");
        add(url, url.replace(/^https?:\/\//, ""));
      }
      for (const mail of block.text.match(EMAIL_RE) ?? []) {
        add(`mailto:${mail}`, mail);
      }
      const covered = found.map((item) => item.href).join(" ");
      for (const bare of block.text.match(BARE_URL_RE) ?? []) {
        if (covered.includes(bare)) continue; // 已被完整 URL 或邮箱覆盖
        add(`https://${bare}`, bare);
      }
      if (found.length === 0) continue;
      const style = bboxToPercent(block.bbox, info.width, info.height);
      if (!style) continue;
      rows.push({ style, links: found });
    }
    return rows;
  }, [info]);
  const activeBox =
    highlight && highlight.page === page && info
      ? bboxToPercent(highlight.bbox, info.width, info.height)
      : null;

  // 被拆散的矢量图/表格：按图注锚定合并成一个完整可点击块（仅前端计算，不改后端数据）
  const autoFigures = useMemo(() => (info && !info.scanned ? detectAutoFigures(info) : []), [info]);
  const mergedIds = useMemo(
    () => new Set(autoFigures.flatMap((fig) => Array.from(fig.memberIds))),
    [autoFigures]
  );
  const syntheticFigures = useMemo<Block[]>(() => {
    if (!info) return [];
    return autoFigures.map((fig) => ({
      id: fig.key,
      type: "figure" as const,
      page: info.page,
      text: "",
      bbox: fig.bbox,
      level: null,
      column: 0,
      font_size: null,
      meta: { autoMerged: true },
    }));
  }, [autoFigures, info]);

  // 浮窗窗口按裁剪块尺寸自适应，打开即整块完整显示（不裁切、不滚动），需要细看再点 +
  const fitLensWindow = (cw: number, ch: number) => {
    const viewerW = viewerRef.current?.clientWidth ?? 900;
    const viewerH = viewerRef.current?.clientHeight ?? 700;
    const chrome = 62; // 标题栏 + 底部状态栏 + 留白
    // 后端裁剪会在 bbox 外扩 3pt，比例需按外扩后的尺寸计算，避免出现 1px 滚动条
    const rw = cw + 6;
    const rh = ch + 6;
    const maxContentW = Math.min(Math.max(viewerW * 0.52, 340), 620, Math.max(260, viewerW - 32));
    const maxContentH = Math.max(200, viewerH - 48 - chrome);
    const scale = Math.max(Math.min(maxContentW / rw, maxContentH / rh, 1.35), 0.3);
    const lensW = Math.max(220, Math.round((rw * scale) / 0.96));
    const contentW = lensW * 0.96;
    const contentH = contentW * (rh / rw);
    return { w: lensW, h: Math.ceil(contentH) + 3, axis: (rw >= rh ? "x" : "y") as "x" | "y" };
  };

  const overlay =
    info && info.width > 0 ? (
      <div className="pointer-events-none absolute inset-0">
        {[...info.blocks.filter((block) => !mergedIds.has(block.id)), ...syntheticFigures]
          .filter(
            (block) =>
              OVERLAY_TYPES.has(block.type) && (block.type === "figure" || block.text.trim().length > 0),
          )
          // 图表/表格后绘制、压在上层：周边正文的 bbox 常与图框重叠，否则点图会命中正文
          .slice()
          .sort((a, b) => Number(isVisualBlock(a.type)) - Number(isVisualBlock(b.type)))
          .map((block) => {
            // 命中区与裁剪区严格取被点击块自身范围：
            // 不并入 group_bbox（后端常把相邻正文/图错并成一组），也不吞并其它邻近块
            let [ex0, ey0, ex1, ey1] = block.bbox;
            // 图/表格：只吸收紧邻的短标题标签（坐标轴名等），保证整幅图完整不丢轴标签
            // （自动合并块已包含全部组成部分，不再额外吸收）
            if (isVisualBlock(block.type) && !block.meta?.autoMerged) {
              for (const b of info.blocks) {
                if (b.id === block.id || b.type !== "heading") continue;
                const t = (b.text ?? "").trim();
                if (!t || t.length > 40) continue;
                const [bx0, by0, bx1, by1] = b.bbox;
                const gapX = Math.max(0, Math.max(bx0 - ex1, ex0 - bx1));
                const gapY = Math.max(0, Math.max(by0 - ey1, ey0 - by1));
                if (Math.hypot(gapX, gapY) <= 24) {
                  ex0 = Math.min(ex0, bx0);
                  ey0 = Math.min(ey0, by0);
                  ex1 = Math.max(ex1, bx1);
                  ey1 = Math.max(ey1, by1);
                }
              }
              ex0 = Math.max(0, ex0 - 2);
              ey0 = Math.max(0, ey0 - 2);
              ex1 = Math.min(info.width, ex1 + 2);
              ey1 = Math.min(info.height, ey1 + 2);
            }
            // 真公式：大括号/分式等常以矢量路径绘制在文字 bbox 之外，左右各留 18pt 边距
            // （被误判为 formula 的正文/标题不扩，保持严格整块不混入相邻行）
            if (block.type === "formula" && displayBlockLabel(block.type, block.text) === "公式") {
              ex0 = Math.max(0, ex0 - 18);
              ex1 = Math.min(info.width, ex1 + 18);
            }
            // 段落以非终止符收尾时向下多取一行，避免裁出半句话
            const endsSentence = /[.。!?！？;；:：)"”'’]$/.test((block.text || "").trim());
            const cropBox: [number, number, number, number] =
              !endsSentence && block.type === "paragraph"
                ? [ex0, ey0, ex1, Math.min(ey1 + 13, info.height)]
                : [ex0, ey0, ex1, ey1];
            const style = bboxToPercent(cropBox, info.width, info.height);
            if (!style) return null;
            return (
              <div
                key={block.id}
                data-type={block.type}
                className="bbox pointer-events-auto cursor-zoom-in"
                style={style}
                onClick={() => {
                  // 点击哪块就只截哪块：严格用该块裁剪框，不合并邻块；
                  // 需要看上下文时用户可点浮窗右上角「整」手动切换
                  const finalBox: [number, number, number, number] = [...cropBox];
                  setLens({
                    id: block.id,
                    type: block.type,
                    bbox: finalBox,
                    label: displayBlockLabel(block.type, block.text),
                  });
                  setLensPos(null);
                  const fit = fitLensWindow(
                    Math.max(finalBox[2] - finalBox[0], 1),
                    Math.max(finalBox[3] - finalBox[1], 1)
                  );
                  setLensAxis(fit.axis);
                  setLensZoom(1);
                  setLensSize({ w: fit.w, h: fit.h });
                  setLensFullPage(false);
                }}
                onMouseEnter={() => setHovered({ type: block.type, text: block.text })}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}
        {activeBox ? (
          <div className="bbox bbox-active pointer-events-none" style={activeBox} />
        ) : null}
        {/* 引用锚点：点击 [12] 直接跳到参考文献条目 */}
        {citations
          .filter((mention) => mention.page === page)
          .map((mention, index) => {
            const style = bboxToPercent(mention.bbox, info.width, info.height);
            if (!style) return null;
            return (
              <button
                key={`${mention.key}-${mention.page}-${index}`}
                type="button"
                className="cite-anchor pointer-events-auto"
                style={style}
                aria-label={`正文引用 [${mention.key}]，查看对应参考文献`}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenCitation?.(mention);
                  setCiteCard({
                    key: mention.key,
                    left: style.left,
                    top: style.top,
                    height: style.height,
                    above: parseFloat(style.top) > 55,
                  });
                }}
              />
            );
          })}
        {blockLinks.map((row, rowIndex) => (
          <div
            key={`links-${rowIndex}`}
            className="pointer-events-none absolute z-20 flex max-w-[92%] flex-wrap gap-1"
            style={{ left: row.style.left, top: `calc(${row.style.top} + ${row.style.height} + 0.5%)` }}
          >
            {row.links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={`打开 ${link.label}`}
                className="pointer-events-auto max-w-[220px] truncate rounded-sm border border-accent/40 bg-paper/95 px-1.5 py-0.5 font-mono text-[9.5px] text-accent shadow-sm hover:bg-accent hover:text-paper"
                onClick={(event) => event.stopPropagation()}
              >
                {truncate(link.label, 42)}
              </a>
            ))}
          </div>
        ))}
        {citeCard ? (
          <div
            className="pointer-events-auto absolute z-30 w-[300px] max-w-[86%] rounded-sm border border-rule bg-paper p-2.5 text-left shadow-lg"
            style={{
              left: citeCard.left,
              top: citeCard.above ? undefined : `calc(${citeCard.top} + ${citeCard.height} + 1.2%)`,
              bottom: citeCard.above ? `calc(100% - ${citeCard.top} + 1.2%)` : undefined,
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] text-accent">[{citeCard.key}]</span>
              <button
                type="button"
                onClick={() => setCiteCard(null)}
                className="font-mono text-[10px] text-ink-faint hover:text-ink"
              >
                关闭
              </button>
            </div>
            {(() => {
              const reference = referenceFor?.(citeCard.key) ?? null;
              if (!reference) {
                return <p className="mt-1 text-[12px] leading-snug text-ink-faint">这篇论文的参考文献未解析出该条目。</p>;
              }
              return (
                <>
                  <p className="mt-1 text-[12px] leading-snug text-ink">
                    {truncate(reference.title || reference.raw, 180)}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-ink-faint">
                    {[reference.authors.slice(0, 3).join(", "), reference.year ? String(reference.year) : ""]
                      .filter(Boolean)
                      .join(" · ") || "作者/年份未识别"}
                    {reference.arxiv_id ? ` · arXiv:${reference.arxiv_id}` : ""}
                  </p>
                </>
              );
            })()}
            <button
              type="button"
              onClick={() => {
                onShowReferencePanel?.(citeCard.key);
                setCiteCard(null);
              }}
              className="mt-2 font-mono text-[10px] text-accent hover:underline"
            >
              在引文面板中查看 →
            </button>
          </div>
        ) : null}
      </div>
    ) : null;

  const pageSurface = (
    <div className="relative" style={{ width: `${zoom * 100}%` }}>
      <img
        key={`${paperId}-${page}-${dpi}`}
        src={imageUrl}
        alt={`第 ${page} 页`}
        draggable={false}
        onLoad={() => setImgReady(true)}
        onError={() => setError(`第 ${page} 页渲染失败（后端可能未提供该页图像）`)}
        onClick={() => setLens(null)}
        className="sheet block w-full"
      />
      {overlay}
    </div>
  );

  // 文本模式：把解析出的语义块按阅读顺序排成网页文本，支持原生选中与复制
  const renderInline = (text: string) => {
    const parts = text.split(
      /(\[[A-Za-z0-9+]{1,20}(?:\s*[,，;；]\s*[A-Za-z0-9+]{1,20})*\]|https?:\/\/[^\s<>"')\]]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g
    );
    return parts.map((part, index) => {
      const cite = /^\[([^\]]+)\]$/.exec(part);
      if (cite) {
        const keys = cite[1]
          .split(/[,，;；]/)
          .map((item) => item.trim())
          .filter(Boolean)
          .filter((key) => referenceFor?.(key));
        if (keys.length > 0) {
          return (
            <span key={index} className="whitespace-nowrap">
              [
              {keys.map((key, i) => (
                <span key={`${key}-${i}`}>
                  {i > 0 ? ", " : ""}
                  <button
                    type="button"
                    onClick={() => onShowReferencePanel?.(key)}
                    className="cursor-pointer border-b border-dashed border-accent-line text-accent hover:bg-accent-wash"
                  >
                    {key}
                  </button>
                </span>
              ))}
              ]
            </span>
          );
        }
      }
      if (/^https?:\/\//.test(part)) {
        return (
          <a
            key={index}
            href={part}
            target="_blank"
            rel="noreferrer noopener"
            className="break-all text-accent underline decoration-dotted"
          >
            {part}
          </a>
        );
      }
      if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(part)) {
        return (
          <a key={index} href={`mailto:${part}`} className="break-all text-accent underline decoration-dotted">
            {part}
          </a>
        );
      }
      return <span key={index}>{part}</span>;
    });
  };

  const textSurface = info ? (
    <div className="mx-auto w-full max-w-[720px] rounded-sm border border-rule bg-white px-7 py-7 text-ink shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-rule pb-2">
        <span className="font-mono text-[10px] text-ink-faint">
          第 {page} 页 · 文本模式（可直接拖选 / Ctrl+A / Ctrl+C）
        </span>
        <span className="font-mono text-[10px] text-ink-faint">{info.blocks.length} blocks</span>
      </div>
      {info.blocks.every((block) => !(block.text || "").trim()) ? (
        <p className="py-6 text-center text-[12px] text-ink-faint">本页没有文本层（可能是扫描件），请切回「原图」查看。</p>
      ) : (
        <div className="text-[13.5px] leading-7">
          {info.blocks.map((block) => {
            const text = (block.text || "").trim();
            if (!text) return null;
            if (block.type === "heading") {
              const level = block.level ?? 2;
              const style =
                level <= 1
                  ? "mt-5 mb-2 font-serif text-[17px] font-semibold"
                  : level === 2
                    ? "mt-4 mb-1.5 font-serif text-[15px] font-semibold"
                    : "mt-3 mb-1 font-serif text-[13.5px] font-semibold";
              return (
                <h3 key={block.id} className={style}>
                  {renderInline(text)}
                </h3>
              );
            }
            if (block.type === "figure") {
              return (
                <p key={block.id} className="my-2 rounded border border-dashed border-rule px-2 py-1.5 text-[11px] text-ink-faint">
                  图表区域，切回「原图」查看
                </p>
              );
            }
            if (block.type === "table") {
              return (
                <pre
                  key={block.id}
                  className="my-2 overflow-x-auto whitespace-pre-wrap rounded bg-raised px-3 py-2 font-mono text-[11.5px] leading-6 text-ink-muted"
                >
                  {text}
                </pre>
              );
            }
            if (block.type === "formula") {
              return (
                <div key={block.id} className="my-2 overflow-x-auto text-center font-mono text-[12px] text-ink-muted">
                  {text}
                </div>
              );
            }
            if (block.type === "caption") {
              return (
                <p key={block.id} className="my-1.5 text-[12px] italic leading-6 text-ink-muted">
                  {renderInline(text)}
                </p>
              );
            }
            if (block.type === "reference" || block.type === "page_number" || block.type === "footer") {
              return (
                <p key={block.id} className="my-1 text-[11px] leading-6 text-ink-faint">
                  {renderInline(text)}
                </p>
              );
            }
            return (
              <p key={block.id} className="mb-3 text-justify">
                {renderInline(text)}
              </p>
            );
          })}
        </div>
      )}
    </div>
  ) : null;

  // 浮窗几何：只按宽度缩放，高度交给图片原始比例，避免字体被拉伸
  const lensBox = lens ? (() => {
    const lensW = lensSize.w;
    const lensH = lensSize.h;
    const imgW = lensW * 0.96 * lensZoom;
    return { lensW, lensH, imgW };
  })() : null;

  // 拖动标题栏移动浮窗，限制在阅读区内
  const startLensDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const root = viewerRef.current;
    const win = event.currentTarget.parentElement;
    if (!root || !win) return;
    event.preventDefault();
    const rootRect = root.getBoundingClientRect();
    const winRect = win.getBoundingClientRect();
    const offsetX = event.clientX - winRect.left;
    const offsetY = event.clientY - winRect.top;
    setLensPos({ x: winRect.left - rootRect.left, y: winRect.top - rootRect.top });
    const onMove = (moveEvent: PointerEvent) => {
      setLensPos({
        x: clamp(moveEvent.clientX - offsetX - rootRect.left, 0, rootRect.width - winRect.width),
        y: clamp(moveEvent.clientY - offsetY - rootRect.top, 0, rootRect.height - winRect.height),
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 拖动右下角调整浮窗大小
  const startLensResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startW = lensSize.w;
    const startH = lensSize.h;
    const rootRect = viewerRef.current?.getBoundingClientRect();
    const maxW = rootRect ? Math.max(280, rootRect.width - 24) : 1200;
    const maxH = rootRect ? Math.max(200, rootRect.height - 80) : 900;
    const onMove = (moveEvent: PointerEvent) => {
      setLensSize({
        w: clamp(startW + moveEvent.clientX - startX, 260, maxW),
        h: clamp(startH + moveEvent.clientY - startY, 180, maxH),
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div ref={viewerRef} className="relative flex min-h-0 flex-1 flex-col bg-sunken">
      {/* ---------------------------------------------------------- 工具条 */}
      <div className="flex min-h-[40px] shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-rule bg-raised px-4 py-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="icon-btn"
            onClick={() => onPageChange(clamp(page - 1, 1, pageCount))}
            disabled={page <= 1}
            title="上一页"
          >
            ‹
          </button>
          <input
            value={draftPage}
            onChange={(event) => setDraftPage(event.target.value)}
            onBlur={(event) => commitPage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") commitPage(draftPage);
              if (event.key === "Escape") setDraftPage(String(page));
            }}
            inputMode="numeric"
            aria-label="页码"
            className="w-9 border-0 border-b border-rule bg-transparent py-0.5 text-center font-mono text-[11.5px] outline-none focus:border-accent"
          />
          <span className="font-mono text-[10.5px] text-ink-faint">/ {pageCount}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onPageChange(clamp(page + 1, 1, pageCount))}
            disabled={page >= pageCount}
            title="下一页"
          >
            ›
          </button>
        </div>

        <span className="h-4 w-px bg-rule" aria-hidden="true" />

        <div className="flex items-center gap-1">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setZoom((value) => clamp(Number((value - 0.1).toFixed(2)), 0.8, 2))}
            disabled={zoom <= 0.8}
            title="缩小"
          >
            −
          </button>
          <span className="w-10 text-center font-mono text-[10.5px] text-ink-muted">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setZoom((value) => clamp(Number((value + 0.1).toFixed(2)), 0.8, 2))}
            disabled={zoom >= 2}
            title="放大"
          >
            +
          </button>
        </div>

        <span className="h-4 w-px bg-rule" aria-hidden="true" />

        <label className="flex items-center gap-1.5">
          <span className="label-caps">DPI</span>
          <select
            value={dpi}
            onChange={(event) => setDpi(Number(event.target.value))}
            className="cursor-pointer border border-rule bg-raised px-1 py-0.5 font-mono text-[10.5px] text-ink-muted outline-none"
          >
            {DPI_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className={"btn " + (bilingual ? "btn-primary" : "")}
          onClick={() => setBilingual((value) => !value)}
          disabled={!bilingual && (!info || info.blocks.length === 0)}
          title={
            !info || info.blocks.length === 0
              ? "本页没有可抽取文本层（扫描件），无法生成对照译文"
              : "并排展示原文与目标语言译文，滚动比例联动"
          }
        >
          双语对照
        </button>

        <button
          type="button"
          className={"btn " + (swapped && bilingual ? "btn-primary" : "")}
          onClick={() => setSwapped((value) => !value)}
          disabled={!bilingual}
          title="互换：交换原文与译文的左右位置（英文↔中文、英文↔泰语等任意语言对通用）"
        >
          互换
        </button>

        <div className="flex items-center overflow-hidden rounded border border-rule">
          {(["image", "text"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              className={
                "px-2 py-0.5 font-mono text-[10.5px] transition-colors " +
                (viewMode === mode ? "bg-accent text-paper" : "bg-raised text-ink-muted hover:text-ink")
              }
            >
              {mode === "image" ? "原图" : "文本"}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          {info?.two_column ? <Chip>双栏</Chip> : null}
          {info?.scanned ? <Chip tone="warn">扫描件</Chip> : null}
          {info ? <Chip title="本页解析出的文本块数量">{info.blocks.length} blocks</Chip> : null}
          {loading ? <Chip>载入</Chip> : null}
        </div>
      </div>

      {error ? (
        <div className="px-4 py-2">
          <ErrorNotice compact message={error} />
        </div>
      ) : null}

      {/* ---------------------------------------------------------- 阅读区 */}
      <div className="flex min-h-0 flex-1">
        <div
          ref={primaryRef}
          onScroll={() => {
            if (!bilingual) return;
            syncScroll(primaryRef.current, translationRef.current);
          }}
          className="min-w-0 flex-1 overflow-auto px-5 py-4"
        >
          {loading && !info ? (
            <div className="flex h-full items-center justify-center">
              <Spinner label="渲染页面" />
            </div>
          ) : viewMode === "text" ? (
            textSurface
          ) : (
            <div className="flex justify-center">{pageSurface}</div>
          )}
        </div>

        {bilingual ? (
          <div
            ref={translationRef}
            onScroll={() => syncScroll(translationRef.current, primaryRef.current)}
            className="flex w-[44%] min-w-[300px] flex-col overflow-auto border-l border-rule bg-raised px-4 py-4"
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-rule pb-1.5">
              <span className="label-caps">译文 · 第 {page} 页</span>
              <div className="flex items-center gap-1">
                <select
                  value={targetLang}
                  onChange={(event) => {
                    const next = event.target.value as TranslateLang;
                    setTargetLang(next);
                    window.localStorage.setItem("paperloom.translateLang", next);
                  }}
                  className="cursor-pointer border border-rule bg-raised px-1 py-0.5 font-mono text-[10px] text-ink-muted outline-none transition-colors hover:border-rule-strong focus:border-accent"
                  title="目标语言：原文语言自动识别；选到与原文相同的语言时自动切换为对译语言"
                >
                  {TRANSLATE_LANGUAGES.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.label}
                    </option>
                  ))}
                </select>
                {meta ? <Chip tone={meta.mode === "live" ? "ok" : "warn"}>{meta.mode}</Chip> : null}
                <Chip>{paragraphs.length} 段</Chip>
              </div>
            </div>

            {autoSwitched && meta ? (
              <p className="mb-2 border-l border-rule-strong pl-2 text-[10.5px] leading-relaxed text-ink-faint">
                原文已是
                {TRANSLATE_LANGUAGES.find((item) => item.code === meta.source)?.label ?? meta.source}
                ，已自动译为
                {TRANSLATE_LANGUAGES.find((item) => item.code === meta.target)?.label ?? meta.target}。
              </p>
            ) : null}

            {translateError ? <ErrorNotice compact message={translateError} /> : null}
            {translating && paragraphs.length === 0 ? <Spinner label="翻译本页段落" /> : null}
            {meta?.mode === "mock" && paragraphs.length > 0 ? (
              <p className="mb-2 border-l border-rule-strong pl-2 text-[10.5px] leading-relaxed text-ink-faint">
                当前为离线演示译文：配置 LLM_API_KEY 后，同一接口会输出真实译文，段落 bbox 对齐关系不变。
              </p>
            ) : null}
            {!translating && paragraphs.length === 0 && !translateError ? (
              info?.scanned ? (
                <div className="border-l-2 bg-sunken px-2.5 py-2" style={{ borderColor: "var(--warn-line)" }}>
                  <p className="text-[11.5px] leading-relaxed text-ink-muted">
                    该 PDF 没有文本层：这一页是扫描图像（虽然看起来像文字，但无法选中或抽取），因此不能生成段落级译文。
                  </p>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-ink-faint">
                    页面图像仍可正常阅读与引用；在环境中安装 Tesseract OCR 后重新解析该论文，即可获得文本块、检索与对照译文。
                  </p>
                </div>
              ) : (
                <p className="py-2 text-[11.5px] text-ink-faint">本页没有可翻译的正文段落。</p>
              )
            ) : null}

            <div className="space-y-2.5">
              {paragraphs.map((paragraph) => (
                <article key={paragraph.block_id} className="border-b border-rule pb-2 last:border-b-0">
                  {swapped ? (
                    <>
                      <p className="text-[12.5px] leading-relaxed text-ink">{paragraph.src}</p>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-ink-faint">{paragraph.dst}</p>
                    </>
                  ) : (
                    <>
                      <p className="text-[12.5px] leading-relaxed text-ink">{paragraph.dst}</p>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-ink-faint">{paragraph.src}</p>
                    </>
                  )}
                  <div className="mt-1 flex items-center gap-1">
                    <span className="font-mono text-[9px] text-ink-faint">{paragraph.block_id.slice(0, 12)}</span>
                    {paragraph.cached ? <Chip title="命中翻译缓存，未重复调用模型">cached</Chip> : null}
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* ------------------------------------------------------- 原文浮窗 */}
      {lens && lensBox ? (
        <div
          className="absolute z-20 overflow-hidden rounded border border-rule-strong bg-raised"
          style={{
            width: lensBox.lensW,
            boxShadow: "var(--sheet-shadow)",
            ...(lensPos ? { left: lensPos.x, top: lensPos.y } : { right: 16, bottom: 36 }),
          }}
        >
          <div
            onPointerDown={startLensDrag}
            className="flex h-8 cursor-grab touch-none select-none items-center justify-between gap-2 border-b border-rule px-2 active:cursor-grabbing"
            title="按住标题栏拖动浮窗"
          >
            <span className="label-caps truncate">
              <span className="mr-1 text-ink-faint">⠿</span>原文浮窗 · {lens.label}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                className="icon-btn"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => setLensZoom((value) => clamp(Number((value - 0.25).toFixed(2)), 1, 5))}
                disabled={lensZoom <= 1}
                title="缩小（文字更小、视野更大）"
              >
                −
              </button>
              <span className="w-9 text-center font-mono text-[10px] text-ink-muted">
                {lensZoom.toFixed(2)}×
              </span>
              <button
                type="button"
                className="icon-btn"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => setLensZoom((value) => clamp(Number((value + 0.25).toFixed(2)), 1, 5))}
                disabled={lensZoom >= 5}
                title="放大（文字更大，最高 5×）"
              >
                +
              </button>
              <button
                type="button"
                className={`icon-btn ${lensFullPage ? "text-accent" : ""}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => {
                  const next = !lensFullPage;
                  setLensFullPage(next);
                  setLensZoom(1);
                  if (next) {
                    // 整页模式同样适配窗口，先让人看到整张页面再滚动细看
                    const fit = fitLensWindow(info?.width ?? 504, info?.height ?? 648);
                    setLensSize({ w: fit.w, h: fit.h });
                    setLensAxis("y");
                  } else if (lens) {
                    // 切回裁剪聚焦时按裁剪块重新适配窗口
                    const fit = fitLensWindow(
                      Math.max(lens.bbox[2] - lens.bbox[0], 1),
                      Math.max(lens.bbox[3] - lens.bbox[1], 1)
                    );
                    setLensSize({ w: fit.w, h: fit.h });
                    setLensAxis(fit.axis);
                  }
                }}
                title={lensFullPage ? "切回裁剪聚焦" : "查看整页（完整不裁切）"}
              >
                {lensFullPage ? "裁" : "整"}
              </button>
              <button
                type="button"
                className="icon-btn"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => {
                  setLens(null);
                  setLensFullPage(false);
                }}
                title="关闭（Esc）"
              >
                ×
              </button>
            </div>
          </div>
          <div
            ref={lensScrollRef}
            onDoubleClick={() => setLensAxis((value) => (value === "y" ? "x" : "y"))}
            className="relative cursor-default overflow-auto bg-white"
            style={{
              width: lensBox.lensW,
              height: lensBox.lensH,
              overscrollBehavior: "contain",
            }}
            title={lensAxis === "y" ? "滚轮上下滚动；双击切换为左右" : "滚轮左右滚动；双击切换为上下"}
          >
            <div className="relative" style={{ width: lensBox.imgW }}>
              <img
                src={lensFullPage ? pageImageUrl(paperId, page, dpi) : pageCropUrl(paperId, page, lens.bbox)}
                alt="原文浮窗预览"
                draggable={false}
                className="block h-auto max-w-none select-none"
                style={{ width: lensBox.imgW }}
                onLoad={(event) => {
                  // 整页模式：图加载完后自动滚动定位到点击块，让用户第一眼看到目标区域
                  if (!lensFullPage) return;
                  const el = lensScrollRef.current;
                  if (!el || !info || info.height <= 0) return;
                  const renderedH = event.currentTarget.clientHeight;
                  if (renderedH <= 0) return;
                  const [, cy0, , cy1] = lens.bbox;
                  const blockCenter = (cy0 + cy1) / 2 / info.height;
                  const target = blockCenter * renderedH - el.clientHeight / 2;
                  el.scrollTop = Math.max(0, Math.min(target, renderedH - el.clientHeight));
                }}
              />
              {/* 浮窗里也叠一层引用锚点：按裁剪框换算位置，点一下同样弹出文献卡片（整页模式不叠） */}
              {!lensFullPage &&
                citations
                .filter((mention) => mention.page === page && mention.bbox.length >= 4)
                .filter((mention) => {
                  const [x0, y0, x1, y1] = mention.bbox;
                  const [cx0, cy0, cx1, cy1] = lens.bbox;
                  return x1 > cx0 && x0 < cx1 && y1 > cy0 && y0 < cy1;
                })
                .map((mention, index) => {
                  const [cx0, cy0, cx1, cy1] = lens.bbox;
                  const cropW = Math.max(cx1 - cx0, 1e-6);
                  const cropH = Math.max(cy1 - cy0, 1e-6);
                  const [x0, y0, x1, y1] = mention.bbox;
                  return (
                    <button
                      key={`lens-${mention.key}-${mention.page}-${index}`}
                      type="button"
                      className="cite-anchor pointer-events-auto"
                      style={{
                        left: `${((x0 - cx0) / cropW) * 100}%`,
                        top: `${((y0 - cy0) / cropH) * 100}%`,
                        width: `${((x1 - x0) / cropW) * 100}%`,
                        height: `${((y1 - y0) / cropH) * 100}%`,
                      }}
                      aria-label={`浮窗引用 [${mention.key}]，查看对应参考文献`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenCitation?.(mention);
                        const style = info ? bboxToPercent(mention.bbox, info.width, info.height) : null;
                        if (style) {
                          setCiteCard({
                            key: mention.key,
                            left: style.left,
                            top: style.top,
                            height: style.height,
                            above: parseFloat(style.top) > 55,
                          });
                        }
                        setLens(null);
                      }}
                    />
                  );
                })}
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-rule py-1 pl-2 pr-4">
            <span className="text-[10px] text-ink-faint">
              {lensFullPage
                ? "整页模式 · 滚轮滚动 · 双击换向 · 拖标题移动"
                : `滚轮${lensAxis === "y" ? "上下" : "左右"} · 双击换向 · 拖标题移动`}
            </span>
            <span className="font-mono text-[9.5px] text-ink-faint">
              p.{page} · {lensFullPage ? `${dpi}DPI` : "1200DPI"}
            </span>
          </div>
          <div
            onPointerDown={startLensResize}
            className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize text-ink-faint"
            title="拖动改变浮窗大小"
            aria-hidden
          >
            <svg viewBox="0 0 16 16" className="h-full w-full">
              <path d="M15 6L6 15M15 11L11 15" stroke="currentColor" strokeWidth="1.4" fill="none" />
            </svg>
          </div>
        </div>
      ) : null}

      {/* ---------------------------------------------------------- 状态条 */}
      <div className="flex h-7 shrink-0 items-center gap-2 border-t border-rule bg-raised px-4">
        {hovered ? (
          <>
            <Chip tone="accent">{displayBlockLabel(hovered.type, hovered.text)}</Chip>
            <span className="min-w-0 flex-1 truncate text-[10.5px] text-ink-muted">
              {hovered.text
                ? truncate(hovered.text.replace(/\s+/g, " "), 220)
                : "点击提取整幅图表（1200DPI）"}
            </span>
          </>
        ) : (
          <span className="text-[10.5px] text-ink-faint">
            悬停仅在底部显示解析块类型；单击正文块打开原文浮窗（1200DPI，最高 5×），单击空白处不弹浮窗：滚轮上下滚动，双击换向，拖标题移窗、拖右下角改大小，Esc 关闭。
          </span>
        )}
        {highlight && highlight.page === page ? (
          <button
            type="button"
            className="btn btn-quiet ml-auto px-1.5 py-0 font-mono text-[9.5px]"
            onClick={onClearHighlight}
          >
            清除高亮
          </button>
        ) : null}
      </div>
    </div>
  );
}
