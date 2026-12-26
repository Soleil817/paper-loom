"use client";

import { useMemo, useState } from "react";
import {
  createTerm,
  deleteTerm,
  updateTerm,
  describeError,
  type Term,
} from "@/lib/api";
import { classNames } from "@/lib/format";
import { Chip, EmptyState, ErrorNotice, SectionLabel } from "../ui";

/** 全局术语本：跨论文共享的术语对照表。编辑后由父级刷新，与写作面板保持同步。 */
export default function TerminologyPanel({
  terms,
  refreshTerms,
}: {
  terms: Term[];
  refreshTerms: () => Promise<void>;
}) {
  const [zh, setZh] = useState("");
  const [en, setEn] = useState("");
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editZh, setEditZh] = useState("");
  const [editEn, setEditEn] = useState("");
  const [editNote, setEditNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return terms;
    return terms.filter(
      (t) =>
        t.zh.toLowerCase().includes(q) ||
        t.en.toLowerCase().includes(q) ||
        t.note.toLowerCase().includes(q)
    );
  }, [terms, query]);

  const add = async () => {
    if (!zh.trim() || !en.trim() || busy) return;
    setBusy(true);
    try {
      await createTerm(zh.trim(), en.trim(), note.trim());
      setZh("");
      setEn("");
      setNote("");
      setError(null);
      await refreshTerms();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (t: Term) => {
    setEditingId(t.id);
    setEditZh(t.zh);
    setEditEn(t.en);
    setEditNote(t.note);
  };

  const saveEdit = async (t: Term) => {
    if (!editZh.trim() || !editEn.trim()) return;
    setBusy(true);
    try {
      await updateTerm(t.id, {
        zh: editZh.trim(),
        en: editEn.trim(),
        note: editNote.trim(),
      });
      setEditingId(null);
      await refreshTerms();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (t: Term) => {
    setBusy(true);
    try {
      await deleteTerm(t.id);
      if (editingId === t.id) setEditingId(null);
      await refreshTerms();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 p-3">
      <SectionLabel extra={<Chip>{terms.length} 条</Chip>}>全局术语本</SectionLabel>

      <div className="rounded border border-rule bg-raised p-2">
        <div className="flex items-center gap-1.5">
          <input
            value={zh}
            onChange={(e) => setZh(e.target.value)}
            placeholder="中文术语"
            className="field flex-1"
          />
          <span className="text-ink-faint">→</span>
          <input
            value={en}
            onChange={(e) => setEn(e.target.value)}
            placeholder="English"
            className="field flex-1"
          />
        </div>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="备注 / 语境（可选）"
          className="field mt-1.5 w-full"
        />
        <button
          type="button"
          className="btn btn-primary mt-1.5 w-full text-[11px]"
          onClick={() => void add()}
          disabled={!zh.trim() || !en.trim() || busy}
        >
          {busy ? "保存中…" : "+ 添加术语"}
        </button>
      </div>

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="搜索术语…"
        className="field w-full"
      />

      {error ? <ErrorNotice compact message={error} /> : null}

      {terms.length === 0 ? (
        <EmptyState compact title="术语本为空" hint="添加术语后，写作面板会自动强制对齐这些译法。" />
      ) : filtered.length === 0 ? (
        <p className="px-1 text-[11px] text-ink-faint">没有匹配「{query}」的术语。</p>
      ) : null}

      <div className="space-y-1.5">
        {filtered.map((t) => {
          const editing = editingId === t.id;
          return (
            <div key={t.id} className="rounded border border-rule bg-paper px-2 py-1.5">
              {editing ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      value={editZh}
                      onChange={(e) => setEditZh(e.target.value)}
                      className="field flex-1"
                    />
                    <span className="text-ink-faint">→</span>
                    <input
                      value={editEn}
                      onChange={(e) => setEditEn(e.target.value)}
                      className="field flex-1"
                    />
                  </div>
                  <input
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="备注（可选）"
                    className="field w-full"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      className="btn btn-quiet text-[10.5px]"
                      onClick={() => setEditingId(null)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary text-[10.5px]"
                      onClick={() => void saveEdit(t)}
                      disabled={!editZh.trim() || !editEn.trim() || busy}
                    >
                      保存
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-1.5 text-[12.5px] text-ink">
                      <span className="font-medium">{t.zh}</span>
                      <span className="text-ink-faint">→</span>
                      <span className="text-ink-muted">{t.en}</span>
                    </p>
                    {t.note ? (
                      <p className="mt-0.5 truncate text-[10.5px] text-ink-faint" title={t.note}>
                        {t.note}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col gap-0.5">
                    <button
                      type="button"
                      className={classNames("icon-btn", "leading-none")}
                      onClick={() => startEdit(t)}
                      title="编辑"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="icon-btn leading-none"
                      onClick={() => void remove(t)}
                      title="删除"
                    >
                      ×
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
