import { Badge } from '@/components/ui/badge'

export function AutoAddedBadge({ className = '' }: { className?: string }) {
  return (
    <Badge variant="secondary" className={`text-[10px] ${className}`} title="Added by TariOne from repeat bank transfers">
      Auto from transfer
    </Badge>
  )
}
