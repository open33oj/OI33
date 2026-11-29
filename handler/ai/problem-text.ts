import { ProblemModel } from 'hydrooj';

// Hydro 5.1 moved problem statements out of `document.content` into the
// `problem.statement` collection and clears the old field. OI33 still supports
// 5.0.x, where `ProblemModel.getStatements` does not exist, so detection is
// runtime-based: statement rows first, legacy content as the fallback.
async function getStatementEntries(pdoc: any): Promise<any[]> {
    if (Array.isArray(pdoc?.statements) && pdoc.statements.length) return pdoc.statements;
    const model: any = ProblemModel;
    if (typeof model?.getStatements !== 'function') return [];
    try {
        const entries = await model.getStatements(pdoc);
        return Array.isArray(entries) ? entries : [];
    } catch {
        return [];
    }
}

/**
 * Plain-text form of a problem statement for prompts.
 * Joins every statement (5.1) or falls back to the legacy `content` field (5.0).
 * File-only statements (PDF etc.) are represented by their filename so the
 * model at least knows they exist.
 */
export async function getProblemStatementText(pdoc: any): Promise<string> {
    if (!pdoc) return '';
    const entries = await getStatementEntries(pdoc);
    const text = entries
        .map((entry: any) => {
            if (typeof entry?.content === 'string' && entry.content.trim()) return entry.content;
            if (entry?.file) return `（本题题面文件：${entry.file}）`;
            return '';
        })
        .filter(Boolean)
        .join('\n\n---\n\n');
    return text || String(pdoc.content || '');
}
