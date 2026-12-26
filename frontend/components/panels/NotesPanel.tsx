"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createNote,
  deleteNote,
  listNotes,
  updateNote,
  type Note,
  describeError,
} from "@/lib/api";
import { classNames } from "@/lib/format";
import { EmptyState, ErrorNotice, SectionLabel, Spinner } from "../ui";

/** 批注笔记：按篇 / 按页的纯文字笔记。点击页码可跳转到对应页。 */
export default function NotesPanel({
  paperId,
  currentPage,
  onJump,
}: {
  paperId: string;
  currentPage: number;
  onJump: (page: number) => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftPage, setDraftPage] = useState(currentPage);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);

  // 切论文时，新建笔记默认落到当前页
  useEffect(() => {
    setDraftPage(currentPage);
  }, [currentPage]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listNotes(paperId);
      setNotes(data);
      setError(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [paperId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 按页分组（保持页码升序）
  const groups = useMemo(() => {
    const map = new Map<number, Note[]>();
    for (const n of notes) {
      const arr = map.get(n.page) ?? [];
      arr.push(n);
      map.set(n.page, arr);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [notes]);

  const submit = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await createNote(paperId, draftPage, text);
      setDraft("");
      await refresh();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (n: Note) => {
    setEditingId(n.id);
    setEditText(n.text);
  };

  const saveEdit = async (n: Note) => {
    const text = editText.trim();
    if (!text) return;
    setBusy(true);
    try {
      await updateNote(paperId, n.id, { text });
      setEditingId(null);
      await refresh();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (n: Note) => {
    setBusy(true);
    try {
      await deleteNote(paperId, n.id);
      if (editingId === n.id) setEditingId(null);
      await refresh();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 p-3">
      <SectionLabel extra={notes.length > 0 ? `${notes.length} 条` : undefined}>批注笔记</SectionLabel>

      <div className="rounded border border-rule bg-raised focus-within:border-accent">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          placeholder="记录这一页的想法、要点或待办…"
          className="w-full resize-y border-0 bg-transparent px-2 py-1.5 text-[12.5px] leading-relaxed text-ink outline-none placeholder:text-ink-faint"
        />
        <div className="flex items-center gap-2 border-t border-rule px-2 py-1.5">
          <span className="label-caps shrink-0">页</span>
          <input
            type="number"
            min={1}
            value={draftPage}
            onChange={(e) => setDraftPage(Math.max(1, Number(e.target.value) || 1))}
            className="field w-16"
          />
          <button
            type="button"
            className="btn btn-primary ml-auto text-[11px]"
            onClick={() => void submit()}
            disabled={!draft.trim() || busy}
          >
            {busy ? "保存中…" : "添加笔记"}
          </button>
        </div>
      </div>

      {error ? <ErrorNotice compact message={error} onRetry={() => void refresh()} /> : null}
      {loading ? <Spinner label="读取笔记" /> : null}

      {!loading && notes.length === 0 ? (
        <EmptyState compact title="还没有笔记" hint="在上方输入内容，按页记录你的批注。" />
      ) : null}

      <div className="space-y-3">
        {groups.map(([page, items]) => (
          <div key={page} className="space-y-1.5">
            <button
              type="button"
              onClick={() => onJump(page)}
              className="flex w-full items-center gap-1.5 text-left"
              title="跳转到该页"
            >
              <span className="label-caps text-accent">第 {page} 页</span>
              <span className="h-px flex-1 bg-rule" aria-hidden="true" />
            </button>
            {items.map((n) => {
              const editing = editingId === n.id;
              return (
                <div key={n.id} className="rounded border border-rule bg-paper px-2 py-1.5">
                  {editing ? (
                    <div className="space-y-1.5">
                      <textarea
                        autoFocus
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        rows={3}
                        className="w-full resize-y border-0 bg-transparent text-[12.5px] leading-relaxed text-ink outline-none"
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
                          onClick={() => void saveEdit(n)}
                          disabled={!editText.trim() || busy}
                        >
                          保存
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-1.5">
                      <p
                        className="min-w-0 flex-1 cursor-pointer whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-ink"
                        onClick={() => onJump(page)}
                        title="点击跳转到该页"
                      >
                        {n.text}
                      </p>
                      <div className="flex shrink-0 flex-col gap-0.5">
                        <button
                          type="button"
                          className={classNames("icon-btn", "leading-none")}
                          onClick={() => startEdit(n)}
                          title="编辑"
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="icon-btn leading-none"
                          onClick={() => void remove(n)}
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
        ))}
      </div>
    </div>
  );
}
