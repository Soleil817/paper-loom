"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { describeError, visualizeCsv, type VisualizeResponse } from "@/lib/api";
import MermaidBlock from "./MermaidBlock";
import { Chip } from "./ui";

const SAMPLE_CSV = `模型,准确率,召回率
GNN,0.842,0.791
BERT,0.887,0.834
GPT-4o,0.913,0.876`;

/** CSV 数据 → Mermaid 图表 / TikZ(pgfplots) 源码转换弹窗（赛题测试项）。 */
export default function CsvVisualizeModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [title, setTitle] = useState("模型准确率对比");
  const [target, setTarget] = useState<"mermaid" | "tikz">("mermaid");
  const [result, setResult] = useState<VisualizeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoRan = useRef(false);

  const run = useCallback(
    async (nextTarget = target, text = csvText, nextTitle = title) => {
      if (!text.trim()) {
        setError("请先粘贴或上传 CSV 内容。");
        return;
      }
      setLoading(true);
      setError(null);
      setCopied(false);
      try {
        const data = await visualizeCsv(text, nextTarget, nextTitle);
        setResult(data);
      } catch (err) {
        setError(describeError(err));
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [csvText, target, title]
  );

  useEffect(() => {
    if (!open) {
      autoRan.current = false;
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (open && !autoRan.current) {
      autoRan.current = true;
      void run();
    }
  }, [open, run]);

  if (!open) return null;

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      setCsvText(text);
      setTitle(file.name.replace(/\.[^.]+$/, "") || title);
      void run(target, text, file.name.replace(/\.[^.]+$/, "") || title);
    };
    reader.readAsText(file, "utf-8");
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("浏览器未授权剪贴板写入，请手动选择源码复制。");
    }
  };

  const download = () => {
    if (!result) return;
    const ext = result.target === "tikz" ? "tex" : "mmd";
    const blob = new Blob([result.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `paperloom-table.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="CSV 转 TikZ / Mermaid"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-[1040px] flex-col overflow-hidden rounded-lg border border-rule bg-raised shadow-xl">
        <header className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
          <div>
            <p className="label-caps">科研绘图 · 赛题测试项</p>
            <h2 className="mt-1 font-serif text-[17px] leading-none text-ink">
              CSV 一键转换 TikZ / Mermaid 图表
            </h2>
          </div>
          <button type="button" className="btn btn-quiet text-[11px]" onClick={onClose}>
            关闭
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-0 overflow-y-auto md:grid-cols-[318px_minmax(0,1fr)]">
          {/* 输入区 */}
          <div className="space-y-4 border-b border-rule p-4 md:border-b-0 md:border-r">
            <div className="flex items-center justify-between gap-2">
              <span className="label-caps">01 · 数据源</span>
              <button
                type="button"
                className="btn btn-quiet px-2 py-1 text-[10.5px]"
                onClick={() => {
                  setCsvText(SAMPLE_CSV);
                  setTitle("模型准确率对比");
                  void run(target, SAMPLE_CSV, "模型准确率对比");
                }}
              >
                恢复示例数据
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/plain"
                className="hidden"
                onChange={(event) => {
                  handleFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                className="btn flex-1 text-[11px]"
                onClick={() => fileRef.current?.click()}
              >
                上传 CSV / TSV 文件
              </button>
              <Chip title="自动识别逗号 / 分号 / 制表符分隔">UTF-8</Chip>
            </div>

            <textarea
              value={csvText}
              onChange={(event) => setCsvText(event.target.value)}
              spellCheck={false}
              rows={8}
              placeholder={"列名1,列名2\n类别A,数值1\n类别B,数值2"}
              className="w-full resize-y rounded-sm border border-rule bg-sunken p-2.5 font-mono text-[11px] leading-relaxed text-ink outline-none focus:border-accent"
            />

            <div className="space-y-1.5">
              <label className="label-caps block" htmlFor="csv-chart-title">
                图表标题
              </label>
              <input
                id="csv-chart-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="w-full rounded-sm border border-rule bg-paper px-2.5 py-1.5 text-[12px] text-ink outline-none focus:border-accent"
                placeholder="例如：模型准确率对比"
              />
            </div>

            <div className="space-y-1.5">
              <span className="label-caps block">02 · 输出格式</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(["mermaid", "tikz"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setTarget(item);
                      if (result) void run(item);
                    }}
                    className={target === item ? "btn btn-primary text-[11.5px]" : "btn text-[11.5px]"}
                    aria-pressed={target === item}
                  >
                    {item === "mermaid" ? "Mermaid 图表" : "TikZ / pgfplots"}
                  </button>
                ))}
              </div>
              <p className="text-[11px] leading-relaxed text-ink-faint">
                自动判定：含数值列生成柱状图（xychart-beta / pgfplots
                坐标序列）；纯文本表生成流程图或 LaTeX 表格。
              </p>
            </div>

            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={() => void run()}
              disabled={loading}
            >
              {loading ? "正在转换…" : "生成图表源码"}
            </button>

            {error ? (
              <p className="rounded-sm border border-err bg-paper px-2.5 py-2 text-[11.5px] text-err">
                {error}
              </p>
            ) : null}
          </div>

          {/* 预览区 */}
          <div className="flex min-h-[320px] min-w-0 flex-col p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="label-caps">03 · 生成结果</span>
                {result ? (
                  <Chip tone="accent">{result.target === "tikz" ? "TikZ" : "Mermaid"}</Chip>
                ) : null}
              </div>
              {result ? (
                <div className="flex items-center gap-1.5">
                  <button type="button" className="btn btn-quiet text-[10.5px]" onClick={() => void copy()}>
                    {copied ? "已复制" : "复制源码"}
                  </button>
                  <button type="button" className="btn btn-quiet text-[10.5px]" onClick={download}>
                    下载 {result.target === "tikz" ? ".tex" : ".mmd"}
                  </button>
                </div>
              ) : null}
            </div>

            <div className="mt-3 min-h-0 flex-1">
              {!result ? (
                <div className="flex h-full min-h-[240px] items-center justify-center rounded-sm border border-dashed border-rule text-[12px] text-ink-faint">
                  {loading ? "正在调用转换引擎…" : "转换结果将显示在这里"}
                </div>
              ) : result.target === "mermaid" ? (
                <div className="space-y-2">
                  <div className="overflow-auto rounded-sm border border-rule bg-paper p-3">
                    <MermaidBlock content={result.content} />
                  </div>
                  <pre className="max-h-[180px] overflow-auto whitespace-pre rounded-sm border border-rule bg-sunken p-2.5 font-mono text-[10.5px] leading-relaxed text-ink">
                    {result.content}
                  </pre>
                </div>
              ) : (
                <pre className="max-h-[420px] min-h-[240px] overflow-auto whitespace-pre rounded-sm border border-rule bg-sunken p-3 font-mono text-[11px] leading-relaxed text-ink">
                  {result.content}
                </pre>
              )}
            </div>

            {result ? (
              <p className="mt-3 border-t border-rule pt-2 text-[10.5px] leading-relaxed text-ink-faint">
                源表预览：
                {result.source_table
                  .split("\n")
                  .slice(0, 2)
                  .join(" / ")
                  .slice(0, 120)}
                …
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
