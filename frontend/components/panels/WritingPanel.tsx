"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createTerm,
  deleteTerm,
  describeError,
  importTerms,
  writingTranslate,
  type Term,
  type WritingResponse,
  type WritingStyle,
} from "@/lib/api";
import { Chip, ErrorNotice, SectionLabel, Spinner } from "../ui";

const STYLES: Array<{ key: WritingStyle; label: string }> = [
  { key: "academic", label: "学术化" },
  { key: "literal", label: "直译" },
  { key: "concise", label: "简洁" },
];
const INPUT_KEY = "paperloom.writingInput";
/** 旧版本地术语表 key，首次挂载时迁移到后端全局术语本后清除。 */
const LEGACY_TERM_KEY = "paperloom.writingTerms";

/** 汉译英写作面板：输入中文 → 三档学术英文对照，术语对齐走全局术语本。 */
export default function WritingPanel({
  terms,
  refreshTerms,
}: {
  terms: Term[];
  refreshTerms: () => Promise<void>;
}) {
  const [input, setInput] = useState("");
  const [styles, setStyles] = useState<WritingStyle[]>(["academic", "literal", "concise"]);
  const [field, setField] = useState("");
  const [showTerms, setShowTerms] = useState(false);
  const [result, setResult] = useState<WritingResponse | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [newZh, setNewZh] = useState("");
  const [newEn, setNewEn] = useState("");
  const [busy, setBusy] = useState(false);

  // 客户端水合：恢复未完成草稿；把旧版 localStorage 术语一次性迁移到后端全局术语本
  useEffect(() => {
    const saved = localStorage.getItem(INPUT_KEY);
    if (saved) setInput(saved);
    try {
      const raw = localStorage.getItem(LEGACY_TERM_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          const items = arr
            .filter(
              (t) =>
                t &&
                typeof t.zh === "string" &&
                typeof t.en === "string" &&
                t.zh.trim() &&
                t.en.trim()
            )
            .map((t) => ({ zh: t.zh, en: t.en }));
          if (items.length > 0) {
            void (async () => {
              try {
                await importTerms(items);
              } catch {
                /* 迁移失败不阻塞使用 */
              }
              localStorage.removeItem(LEGACY_TERM_KEY);
              await refreshTerms();
            })();
          } else {
            localStorage.removeItem(LEGACY_TERM_KEY);
          }
        }
      }
    } catch {
      /* 损坏数据忽略 */
    }
    // 仅在挂载时执行一次迁移
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(INPUT_KEY, input);
    } catch {
      /* ignore */
    }
  }, [input]);

  const toggleStyle = (s: WritingStyle) =>
    setStyles((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const addTerm = async () => {
    if (!newZh.trim() || !newEn.trim() || busy) return;
    setBusy(true);
    try {
      await createTerm(newZh.trim(), newEn.trim());
      setNewZh("");
      setNewEn("");
      await refreshTerms();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const removeTerm = async (id: string) => {
    setBusy(true);
    try {
      await deleteTerm(id);
      await refreshTerms();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const run = useCallback(async () => {
    const text = input.trim();
    if (!text || styles.length === 0 || loading) return;
    setLoading(true);
    setError(null);
    try {
      const termList = terms.map((t) => ({ zh: t.zh, en: t.en }));
      const res = await writingTranslate(text, styles, termList, field.trim() || undefined);
      setResult(res);
      setActiveIdx(0);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [input, styles, terms, field, loading]);

  const copy = async () => {
    const v = result?.versions[activeIdx];
    if (!v) return;
    try {
      await navigator.clipboard.writeText(v.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* ignore */
    }
  };

  const active = result?.versions[activeIdx];

  return (
    <div className="space-y-3 p-3">
      <SectionLabel extra={result ? `${result.versions.length} 版 · ${result.mode}` : undefined}>
        汉译英写作
      </SectionLabel>

      <div className="rounded border border-rule bg-raised focus-within:border-accent">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={5}
          placeholder="输入中文句子或段落，生成学术英文…（草稿自动保存在本地）"
          className="w-full resize-y border-0 bg-transparent px-2 py-1.5 text-[12.5px] leading-relaxed text-ink outline-none placeholder:text-ink-faint"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="label-caps">风格</span>
        {STYLES.map((s) => {
          const on = styles.includes(s.key);
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => toggleStyle(s.key)}
              className={on ? "chip chip-accent" : "chip"}
              aria-pressed={on}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <span className="label-caps shrink-0">领域</span>
        <input
          value={field}
          onChange={(e) => setField(e.target.value)}
          placeholder="如：计算机视觉 / 生物医学（可选，用于语体与术语对齐）"
          className="field"
        />
      </div>

      <div className="card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowTerms((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-sunken"
        >
          <span className="label-caps">术语表（强制对齐 · 全局共享）</span>
          <span className="flex items-center gap-1.5">
            <Chip>{terms.length} 条</Chip>
            <span className="font-mono text-[10px] text-ink-faint">{showTerms ? "收起" : "展开"}</span>
          </span>
        </button>
        {showTerms ? (
          <div className="space-y-1.5 border-t border-rule px-2.5 py-2">
            {terms.length === 0 ? (
              <p className="px-1 text-[11px] text-ink-faint">
                暂无术语。在此添加，或到「术语」标签页统一管理；翻译时会强制对齐这些译法。
              </p>
            ) : (
              terms.map((t) => (
                <div key={t.id} className="flex items-center gap-1.5">
                  <span className="field flex-1 truncate bg-transparent px-1.5 py-1 text-[12px] text-ink">
                    {t.zh}
                  </span>
                  <span className="text-ink-faint">→</span>
                  <span className="field flex-1 truncate bg-transparent px-1.5 py-1 text-[12px] text-ink-muted">
                    {t.en}
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => void removeTerm(t.id)}
                    title="删除"
                  >
                    ×
                  </button>
                </div>
              ))
            )}
            <div className="flex items-center gap-1.5 border-t border-rule pt-1.5">
              <input
                value={newZh}
                onChange={(e) => setNewZh(e.target.value)}
                placeholder="中文"
                className="field flex-1"
              />
              <span className="text-ink-faint">→</span>
              <input
                value={newEn}
                onChange={(e) => setNewEn(e.target.value)}
                placeholder="English"
                className="field flex-1"
              />
              <button
                type="button"
                className="btn btn-quiet text-[10.5px]"
                onClick={() => void addTerm()}
                disabled={!newZh.trim() || !newEn.trim() || busy}
              >
                添加
              </button>
            </div>
            <p className="px-1 text-[10px] text-ink-faint">
              提示：完整增删改请到左侧「术语」标签页，所有论文共享同一份术语本。
            </p>
          </div>
        ) : null}
      </div>

      <button
        type="button"
        className="btn btn-primary w-full"
        onClick={() => void run()}
        disabled={!input.trim() || styles.length === 0 || loading}
      >
        {loading ? "生成中…" : "生成学术英文"}
      </button>

      {loading && !result ? <Spinner label="调用写作模型" /> : null}
      {error ? <ErrorNotice compact message={error} onRetry={() => void run()} /> : null}

      {result && result.versions.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {result.versions.map((v, i) => (
              <button
                key={v.style}
                type="button"
                onClick={() => setActiveIdx(i)}
                className={i === activeIdx ? "chip chip-accent" : "chip"}
                aria-pressed={i === activeIdx}
              >
                {v.label}
              </button>
            ))}
          </div>
          <div className="card">
            <div className="flex items-center justify-between gap-2 border-b border-rule bg-sunken px-2.5 py-1.5">
              <span className="label-caps">{active?.label ?? ""} 译文</span>
              <button
                type="button"
                className="btn btn-quiet px-1.5 py-0 font-mono text-[10px]"
                onClick={() => void copy()}
              >
                {copied ? "已复制" : "复制"}
              </button>
            </div>
            <p className="whitespace-pre-wrap px-2.5 py-2 text-[12.5px] leading-relaxed text-ink">
              {active?.text}
            </p>
          </div>
          {result.notes ? (
            <p className="px-1 text-[11px] leading-relaxed text-ink-muted">备注：{result.notes}</p>
          ) : null}
          {result.mode === "mock" ? (
            <p className="px-1 text-[10px] text-ink-faint">
              当前为离线占位模式，配置 LLM_API_KEY 后可获得真实译文。
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
