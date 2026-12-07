import { Input, Label } from '@/components/ui'

export const APPROVER_PIN = /^\d{4}$/

export function ApproverPinField({ value, onChange }: { value: string; onChange: (pin: string) => void }) {
  return (
    <div>
      <Label>Supervisor or manager PIN</Label>
      <Input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
        placeholder="••••"
      />
      <p className="mt-1 text-xs text-muted-foreground">A supervisor or manager needs to approve this.</p>
    </div>
  )
}
