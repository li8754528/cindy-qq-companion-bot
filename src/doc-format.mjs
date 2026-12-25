const clean = (value, max = 120) =>
  typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max)
    : "";

export function formatDocListReply(result, query = "") {
  const cleanQuery = clean(query, 80);
  const items = Array.isArray(result?.items) ? result.items : [];
  const total = Number.isInteger(result?.total) ? result.total : items.length;
  const multiProject = Number.isInteger(result?.projectCount) && result.projectCount > 1;
  if (!items.length) {
    if (result?.indexFound === 0 && Number.isInteger(result?.indexErrors) && result.indexErrors > 0) {
      return "需求清单文件损坏或不可读取，请联系管理员检查 proposals/index.json。";
    }
    if (cleanQuery) return `未找到匹配「${cleanQuery}」的需求记录。`;
    if (!result?.indexFound) return "当前项目暂未启用需求清单（未找到 proposals/index.json）。";
    return "当前暂无需求记录。";
  }

  if (cleanQuery && items.length === 1) {
    const it = items[0];
    const lines = [
      `需求详情：${it.id}`,
      `- 名称：${it.title}`,
      `- 状态：${it.status}${it.version ? `（${it.version}）` : ""}`,
      `- 玩法域：${it.domain || "BY"}`,
      `- 最后更新：${it.updatedAt || "-"}`,
    ];
    if (multiProject && it.groupLabel) lines.push(`- 所属群：${it.groupLabel}`);
    if (it.source) lines.push(`- 策划源文档：${it.source}`);
    if (it.branch) lines.push(`- 开发分支：${it.branch}`);
    if (it.svnRev) lines.push(`- SVN版本：${it.svnRev}`);
    return lines.join("\n").slice(0, 1800);
  }

  const header = cleanQuery
    ? `需求状态清单（匹配「${cleanQuery}」，共 ${total} 条）：`
    : `需求状态清单（共 ${total} 条）：`;
  const lines = [header];
  let used = header.length;
  let shown = 0;
  for (const it of items) {
    const prefix = multiProject && it.groupLabel ? `[${it.groupLabel}] ` : "";
    const line = `- ${prefix}${it.id} | ${it.title} | ${it.status} | ${it.updatedAt || "-"}`;
    if (shown > 0 && used + line.length + 40 > 1760) break;
    lines.push(line);
    used += line.length + 1;
    shown += 1;
  }
  if (total > shown) {
    lines.push(`（仅展示最新 ${shown} 条，可发 /doc <编号或关键词> 筛选）`);
  }
  if (Number.isInteger(result?.indexErrors) && result.indexErrors > 0) {
    lines.push(`（注：另有 ${result.indexErrors} 个项目需求清单读取异常，部分结果可能缺失）`);
  }
  return lines.join("\n").slice(0, 1800);
}
