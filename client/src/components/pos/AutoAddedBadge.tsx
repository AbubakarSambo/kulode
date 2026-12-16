import { Badge } from '@/components/ui/badge'

export function AutoAddedBadge({ className = '' }: { className?: string }) {
  return (
    <Badge variant="secondary" className={`text-[10px] ${className}`} title="Added by TariOne from a bank transfer">
      Auto from transfer
    </Badge>
  )
}
