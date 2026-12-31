// Reads what a thread's agent asks from the item that T3 Code keeps of it (`OrchestrationV2UserInputQuestion` in its packages/contracts/src/orchestrationV2.ts).
import type { QuestionPart, ThreadQuestion } from "../shared.ts";

const words = (value: unknown) => (typeof value === "string" ? value : "");
const count = (value: unknown) => (typeof value === "number" ? value : null);
const partIn = (each: any): QuestionPart => {
  const several = each.multiSelect === true;
  const required = typeof each.required === "boolean" ? each.required : null;
  return {
    id: String(each.id), header: words(each.header), text: words(each.question), several, required,
    options: (Array.isArray(each.options) ? each.options : []).map((option: any) => ({ value: words(option.value ?? option.label), label: words(option.label), description: words(option.description) })),
    least: count(each.minSelections) ?? 1, most: count(each.maxSelections),
    // Words cannot stand in for options of which some have to be picked.
    takesWords: each.allowCustomAnswer !== false && !(several && required === true && count(each.minSelections) !== null),
    initial: words(each.initialAnswer),
  };
};
// Null where it has nothing to answer.
export const questionIn = (id: string, item: { questions?: unknown }): ThreadQuestion | null => {
  const parts = Array.isArray(item.questions) ? item.questions.map(partIn) : [];
  return parts.length > 0 ? { id, parts } : null;
};
