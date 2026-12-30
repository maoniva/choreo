import { BanIcon, CircleCheckIcon, CircleDashedIcon, ClipboardCheckIcon, EyeIcon, GitMergeIcon, HammerIcon, WrenchIcon, type LucideProps } from "lucide-react"
import type { Stage } from "@/lib/live"

const ICONS = { blocked: BanIcon, queued: CircleDashedIcon, building: HammerIcon, review: EyeIcon, fixing: WrenchIcon, checks: ClipboardCheckIcon, merging: GitMergeIcon, landed: CircleCheckIcon }
export function StageIcon({ stage, ...props }: { stage: Stage } & LucideProps) {
  const Icon = ICONS[stage]
  return <Icon aria-hidden {...props} />
}
