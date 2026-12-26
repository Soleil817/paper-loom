/** 引用标注 [S1] → 可点击锚点，交给 Markdown 渲染成溯源按钮。
 *  兼容后端把引用包在行内代码里的写法（`[S1]`），并跳过围栏代码块。 */
export function linkCitations(answer: string): string {
  return answer
    .split(/(```[\s\S]*?```)/g)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(/`?\[S(\d+)\]`?/g, (_match, index: string) => `[S${index}](#source-${index})`)
    )
    .join("");
}
