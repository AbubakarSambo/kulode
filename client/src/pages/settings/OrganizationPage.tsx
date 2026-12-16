import { useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ImagePlus, X, Lock } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Header } from '@/components/layout'
import { DEFAULT_FOOTER_MESSAGE } from '@/lib/printBill'
import { Button, Input, Label, Textarea, Card, CardContent, CardHeader, CardTitle } from '@/components/ui'
import { organizationsApi } from '@/api'
import { useSubscription } from '@/hooks/useSubscription'
import { posthog } from '@/lib/posthog'

const organizationSchema = z.object({
  name: z.string().min(1, 'Organization name is required'),
  email: z.string().email('Invalid email').or(z.literal('')).optional(),
  phone: z.string().max(50).optional(),
  address: z.string().optional(),
  rcNumber: z.string().max(50).optional(),
  tin: z.string().max(50).optional(),
  invoicePrefix: z.string().max(10).optional(),
  vatEnabled: z.boolean().optional(),
  showQrCode: z.boolean().optional(),
  showTakingsStrip: z.boolean().optional(),
  waitersOwnTablesOnly: z.boolean().optional(),
  attachCustomerAfterAutoClose: z.boolean().optional(),
  createCustomersFromTransfers: z.boolean().optional(),
  creditSaleApproval: z.boolean().optional(),
  itemUndoWindowSeconds: z.number().int().min(0).max(600).optional(),
  shiftStartTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Use HH:mm format').optional(),
  shiftEndTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Use HH:mm format').optional(),
  taxRate: z.number().min(0).max(100).optional(),
  entertainmentTaxEnabled: z.boolean().optional(),
  entertainmentTaxRate: z.number().min(0).max(100).optional(),
  serviceChargeEnabled: z.boolean().optional(),
  serviceChargeRate: z.number().min(0).max(100).optional(),
  paymentTerms: z.string().max(2000).optional(),
  defaultNotes: z.string().max(2000).optional(),
  receiptBankName: z.string().max(255).optional(),
  receiptBankAccountNumber: z.string().max(50).optional(),
  receiptBankAccountName: z.string().max(255).optional(),
  receiptFooterMessage: z.string().max(200).optional(),
  ownerWhatsappPhone: z.string().max(500).optional(),
  ownerReportEmail: z
    .string()
    .max(500)
    .optional()
    .refine(
      (v) => {
        const parts = (v ?? '').split(/[,;\n]/).map((p) => p.trim()).filter(Boolean)
        return parts.length <= 5 && parts.every((p) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p))
      },
      'Enter up to 5 valid email addresses, separated by commas',
    ),
})

type OrganizationFormData = z.infer<typeof organizationSchema>

export function OrganizationPage() {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { effectivePlan } = useSubscription()
  const isPro = effectivePlan === 'PRO' || effectivePlan === 'BUSINESS'

  const { data: organization, isLoading } = useQuery({
    queryKey: ['organization'],
    queryFn: () => organizationsApi.getCurrent(),
  })


  const uploadLogoMutation = useMutation({
    mutationFn: (file: File) => organizationsApi.uploadLogo(file),
    onSuccess: () => {
      posthog.capture('org_logo_uploaded')
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      toast.success('Logo uploaded')
    },
    onError: () => toast.error('Failed to upload logo'),
  })

  const removeLogoMutation = useMutation({
    mutationFn: () => organizationsApi.removeLogo(),
    onSuccess: () => {
      posthog.capture('org_logo_removed')
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      toast.success('Logo removed')
    },
    onError: () => toast.error('Failed to remove logo'),
  })

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<OrganizationFormData>({
    resolver: zodResolver(organizationSchema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      address: '',
      rcNumber: '',
      tin: '',
      invoicePrefix: '',
      vatEnabled: false,
      showQrCode: false,
      showTakingsStrip: false,
      waitersOwnTablesOnly: false,
      attachCustomerAfterAutoClose: false,
      createCustomersFromTransfers: false,
      creditSaleApproval: false,
      itemUndoWindowSeconds: 20,
      shiftStartTime: '00:00',
      shiftEndTime: '23:59',
      taxRate: 0,
      entertainmentTaxEnabled: false,
      entertainmentTaxRate: 0,
      serviceChargeEnabled: false,
      serviceChargeRate: 0,
      paymentTerms: '',
      defaultNotes: '',
      receiptBankName: '',
      receiptBankAccountNumber: '',
      receiptBankAccountName: '',
      receiptFooterMessage: '',
      ownerWhatsappPhone: '',
      ownerReportEmail: '',
    },
  })

  useEffect(() => {
    if (organization) {
      reset({
        name: organization.name,
        email: organization.email || '',
        phone: organization.phone || '',
        address: organization.address || '',
        rcNumber: organization.rcNumber || '',
        tin: organization.tin || '',
        invoicePrefix: organization.invoicePrefix,
        vatEnabled: organization.vatEnabled,
        showQrCode: organization.showQrCode ?? false,
        showTakingsStrip: organization.showTakingsStrip ?? false,
        waitersOwnTablesOnly: organization.waitersOwnTablesOnly ?? false,
        attachCustomerAfterAutoClose: organization.attachCustomerAfterAutoClose ?? false,
        createCustomersFromTransfers: organization.createCustomersFromTransfers ?? false,
        creditSaleApproval: organization.creditSaleApproval ?? false,
        itemUndoWindowSeconds: organization.itemUndoWindowSeconds ?? 20,
        shiftStartTime: organization.shiftStartTime || '00:00',
        shiftEndTime: organization.shiftEndTime || '23:59',
        taxRate: Number(organization.taxRate) || 0,
        entertainmentTaxEnabled: organization.entertainmentTaxEnabled,
        entertainmentTaxRate: Number(organization.entertainmentTaxRate) || 0,
        serviceChargeEnabled: organization.serviceChargeEnabled,
        serviceChargeRate: Number(organization.serviceChargeRate) || 0,
        paymentTerms: organization.paymentTerms || '',
        defaultNotes: organization.defaultNotes || '',
        receiptBankName: organization.receiptBankName || '',
        receiptBankAccountNumber: organization.receiptBankAccountNumber || '',
        receiptBankAccountName: organization.receiptBankAccountName || '',
        receiptFooterMessage: organization.receiptFooterMessage || '',
        ownerWhatsappPhone: organization.ownerWhatsappPhone || '',
        ownerReportEmail: organization.ownerReportEmail || '',
      })
    }
  }, [organization, reset])

  const updateMutation = useMutation({
    mutationFn: (data: OrganizationFormData) =>
      organizationsApi.updateCurrent({
        ...data,
        email: data.email || undefined,
        vatEnabled: !!data.vatEnabled,
        showQrCode: !!data.showQrCode,
        showTakingsStrip: !!data.showTakingsStrip,
        waitersOwnTablesOnly: !!data.waitersOwnTablesOnly,
        attachCustomerAfterAutoClose: !!data.attachCustomerAfterAutoClose,
        createCustomersFromTransfers: !!data.createCustomersFromTransfers,
        creditSaleApproval: !!data.creditSaleApproval,
        itemUndoWindowSeconds: Math.max(0, Math.min(600, Math.round(Number(data.itemUndoWindowSeconds) || 0))),
        taxRate: Number(data.taxRate) || 0,
        entertainmentTaxEnabled: !!data.entertainmentTaxEnabled,
        entertainmentTaxRate: Number(data.entertainmentTaxRate) || 0,
        serviceChargeEnabled: !!data.serviceChargeEnabled,
        serviceChargeRate: Number(data.serviceChargeRate) || 0,
        paymentTerms: data.paymentTerms || '',
        defaultNotes: data.defaultNotes || '',
      }),
    onSuccess: () => {
      posthog.capture('org_profile_updated')
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      toast.success('Organization settings saved')
    },
    onError: (error: any) => {
      toast.error('Failed to save settings', {
        description: error.response?.data?.message || 'Please try again',
      })
    },
  })

  const onSubmit = (data: OrganizationFormData) => {
    updateMutation.mutate(data)
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header title="Organization" description="Manage your business information and invoice defaults" />
        <div className="flex flex-1 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header
        title="Organization"
        description="Manage your business information and invoice defaults"
      />

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        <form onSubmit={handleSubmit(onSubmit)} className="mx-auto max-w-2xl space-y-6">
          {/* Logo */}
          <Card>
            <CardHeader>
              <CardTitle>Organization Logo</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-4 text-sm text-muted-foreground">
                Your logo will appear in the top-left of every invoice PDF.
              </p>
              {isPro ? (
                <>
                  {organization?.logo ? (
                    <div className="flex items-start gap-4">
                      <img
                        src={organization.logo}
                        alt="Organization logo"
                        className="h-16 max-w-[160px] rounded-md border object-contain p-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={removeLogoMutation.isPending}
                        onClick={() => removeLogoMutation.mutate()}
                      >
                        <X className="mr-2 h-4 w-4" />
                        Remove
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadLogoMutation.isPending}
                      className="flex h-20 w-full items-center justify-center gap-2 rounded-md border-2 border-dashed border-muted-foreground/30 text-sm text-muted-foreground transition-colors hover:border-muted-foreground/60 hover:text-foreground disabled:opacity-50"
                    >
                      <ImagePlus className="h-5 w-5" />
                      {uploadLogoMutation.isPending ? 'Uploading...' : 'Click to upload logo'}
                    </button>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) uploadLogoMutation.mutate(file)
                      e.target.value = ''
                    }}
                  />
                  <p className="mt-2 text-xs text-muted-foreground">PNG, JPG or SVG · Max 2MB</p>
                </>
              ) : (
                <div className="flex items-center justify-between rounded-md border border-dashed p-4">
                  <div className="flex items-center gap-3 text-sm text-muted-foreground">
                    <Lock className="h-4 w-4 shrink-0" />
                    <span>Free plan invoices show <strong>"Powered by Tari1"</strong>. Upgrade to add your logo.</span>
                  </div>
                  <Link to="/settings/billing">
                    <Button type="button" size="sm">Upgrade</Button>
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Business Info */}
          <Card>
            <CardHeader>
              <CardTitle>Business Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name" required>Organization Name</Label>
                <Input
                  id="name"
                  {...register('name')}
                  error={errors.name?.message}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    {...register('email')}
                    error={errors.email?.message}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone">Phone</Label>
                  <Input
                    id="phone"
                    {...register('phone')}
                    error={errors.phone?.message}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="ownerWhatsappPhone">Boss's WhatsApp Number(s)</Label>
                <Input
                  id="ownerWhatsappPhone"
                  placeholder="e.g., 08130000101, +2348030001111"
                  {...register('ownerWhatsappPhone')}
                  error={errors.ownerWhatsappPhone?.message}
                />
                <p className="text-xs text-muted-foreground">
                  Where the "Send via WhatsApp" button on the Dashboard sends the sales summary. Separate multiple
                  numbers with commas.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="ownerReportEmail">Boss's Email Address(es)</Label>
                <Input
                  id="ownerReportEmail"
                  placeholder="e.g., boss@example.com, accounts@example.com"
                  {...register('ownerReportEmail')}
                  error={errors.ownerReportEmail?.message}
                />
                <p className="text-xs text-muted-foreground">
                  The sales summary is also emailed here when a shift is closed. Separate multiple addresses with
                  commas. Leave empty to turn it off.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="address">Address</Label>
                <Textarea
                  id="address"
                  {...register('address')}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="rcNumber">CAC RC Number</Label>
                <Input
                  id="rcNumber"
                  placeholder="e.g., RC1234567"
                  {...register('rcNumber')}
                  error={errors.rcNumber?.message}
                />
                <p className="text-xs text-muted-foreground">
                  Shown on invoice PDFs to comply with CAC/CAMA 2020 business-letter requirements.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="tin">Tax Identification Number (TIN)</Label>
                <Input
                  id="tin"
                  placeholder="e.g., 12345678-0001"
                  {...register('tin')}
                  error={errors.tin?.message}
                />
                <p className="text-xs text-muted-foreground">
                  Shown on invoice PDFs and used by the Tax compliance checklist.
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Invoice Defaults */}
          <Card>
            <CardHeader>
              <CardTitle>Invoice Defaults</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="invoicePrefix">Invoice Prefix</Label>
                <Input
                  id="invoicePrefix"
                  placeholder="INV"
                  {...register('invoicePrefix')}
                  error={errors.invoicePrefix?.message}
                />
              </div>

              <div className="space-y-3">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('vatEnabled') || false}
                    onChange={(e) => {
                      setValue('vatEnabled', e.target.checked, { shouldDirty: true })
                      if (e.target.checked && !watch('taxRate')) {
                        setValue('taxRate', 7.5, { shouldDirty: true })
                      }
                    }}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Enable VAT</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  Applies VAT at the rate below to both invoices and POS orders. The same default
                  is shown (and can be saved) in the onboarding invoice setup.
                </p>
                {watch('vatEnabled') && (
                  <div className="space-y-2">
                    <Label htmlFor="taxRate">VAT Rate (%)</Label>
                    <Input
                      id="taxRate"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      className="max-w-[200px]"
                      {...register('taxRate', { valueAsNumber: true })}
                      error={errors.taxRate?.message}
                    />
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('entertainmentTaxEnabled') || false}
                    onChange={(e) => {
                      setValue('entertainmentTaxEnabled', e.target.checked, { shouldDirty: true })
                      if (e.target.checked && !watch('entertainmentTaxRate')) {
                        setValue('entertainmentTaxRate', 5, { shouldDirty: true })
                      }
                    }}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Enable Entertainment Tax</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  A second, stackable tax for POS orders (e.g. a state consumption/entertainment
                  tax on restaurant or bar bills). Waiters can toggle it on or off per order on the
                  Sell screen once enabled here.
                </p>
                {watch('entertainmentTaxEnabled') && (
                  <div className="space-y-2">
                    <Label htmlFor="entertainmentTaxRate">Entertainment Tax Rate (%)</Label>
                    <Input
                      id="entertainmentTaxRate"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      className="max-w-[200px]"
                      {...register('entertainmentTaxRate', { valueAsNumber: true })}
                      error={errors.entertainmentTaxRate?.message}
                    />
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('serviceChargeEnabled') || false}
                    onChange={(e) => {
                      setValue('serviceChargeEnabled', e.target.checked, { shouldDirty: true })
                      if (e.target.checked && !watch('serviceChargeRate')) {
                        setValue('serviceChargeRate', 10, { shouldDirty: true })
                      }
                    }}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Enable Service Charge</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  A gratuity/service fee added to POS orders — not a tax, kept separate from VAT
                  and entertainment tax on receipts. Waiters can toggle it on or off per order on
                  the Sell screen once enabled here.
                </p>
                {watch('serviceChargeEnabled') && (
                  <div className="space-y-2">
                    <Label htmlFor="serviceChargeRate">Service Charge Rate (%)</Label>
                    <Input
                      id="serviceChargeRate"
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      className="max-w-[200px]"
                      {...register('serviceChargeRate', { valueAsNumber: true })}
                      error={errors.serviceChargeRate?.message}
                    />
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('showQrCode') || false}
                    onChange={(e) => setValue('showQrCode', e.target.checked, { shouldDirty: true })}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Show address QR code on invoice PDF</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  Adds a scannable QR code of your business address to the bottom-right of every invoice PDF.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="paymentTerms">Default Payment Terms</Label>
                <Textarea
                  id="paymentTerms"
                  placeholder="e.g., Payment due within 30 days of invoice date."
                  rows={4}
                  {...register('paymentTerms')}
                  error={errors.paymentTerms?.message}
                />
                <p className="text-xs text-muted-foreground">
                  These terms will be automatically added to new invoices.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="defaultNotes">Default Invoice Notes</Label>
                <Textarea
                  id="defaultNotes"
                  placeholder="e.g., Thank you for your business!"
                  rows={4}
                  {...register('defaultNotes')}
                  error={errors.defaultNotes?.message}
                />
                <p className="text-xs text-muted-foreground">
                  These notes will be automatically added to new invoices.
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Business Hours */}
          <Card>
            <CardHeader>
              <CardTitle>Business Hours</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Defines what counts as one business day for your reports and dashboards — e.g. sales
                made at 1am under a 6:00 PM start time still count toward the previous day's shift.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="shiftStartTime">Shift Start Time</Label>
                  <Input
                    id="shiftStartTime"
                    type="time"
                    {...register('shiftStartTime')}
                    error={errors.shiftStartTime?.message}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="shiftEndTime">Shift End Time</Label>
                  <Input
                    id="shiftEndTime"
                    type="time"
                    {...register('shiftEndTime')}
                    error={errors.shiftEndTime?.message}
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                If the end time is earlier than (or equal to) the start time, the shift is treated as
                running overnight into the next calendar day.
              </p>
              <div className="space-y-3 border-t border-border pt-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('showTakingsStrip') || false}
                    onChange={(e) => setValue('showTakingsStrip', e.target.checked, { shouldDirty: true })}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Show today's takings to floor staff</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  Waiters, cashiers and supervisors see a live strip at the top of the POS pages with
                  today's paid and open order totals for this branch.
                </p>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('waitersOwnTablesOnly') || false}
                    onChange={(e) => setValue('waitersOwnTablesOnly', e.target.checked, { shouldDirty: true })}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Waiters keep to their own tables</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  Waiters see free tables and their own. Other waiters' tables show as taken and can't be
                  opened or changed. Moving a table or changing its waiter is for cashiers and above, so
                  at handover a supervisor reassigns the tables of anyone going home.
                </p>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('attachCustomerAfterAutoClose') || false}
                    onChange={(e) => setValue('attachCustomerAfterAutoClose', e.target.checked, { shouldDirty: true })}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Add the customer after a card or transfer payment</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  A card swipe or bank transfer closes the order the moment it lands. With this on, the order
                  reminds the waiter to add the customer for 5 minutes, and with loyalty on they can do it
                  without a supervisor's PIN, so the customer still earns their credit.
                </p>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('createCustomersFromTransfers') || false}
                    onChange={(e) => setValue('createCustomersFromTransfers', e.target.checked, { shouldDirty: true })}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Add repeat transfer payers as customers</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  When the same account pays for orders by Moniepoint transfer on a second day, TariOne adds
                  a customer under the sender's name and tags them "Auto from transfer". They stay out of the
                  till's customer list until you give them a phone number. Card payments don't say who paid.
                </p>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={watch('creditSaleApproval') || false}
                    onChange={(e) => setValue('creditSaleApproval', e.target.checked, { shouldDirty: true })}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm font-medium">Credit sales need approval</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  A wallet payment that puts a customer into debt needs a supervisor's or manager's PIN.
                  Paying from money already in the wallet doesn't. Set up their PINs before turning this on.
                </p>
              </div>
              <div className="space-y-2 border-t border-border pt-4">
                <Label htmlFor="itemUndoWindowSeconds">Undo window for new items and orders (seconds)</Label>
                <Input
                  id="itemUndoWindowSeconds"
                  type="number"
                  min={0}
                  max={600}
                  className="max-w-[8rem]"
                  {...register('itemUndoWindowSeconds', { valueAsNumber: true })}
                />
                <p className="text-xs text-muted-foreground">
                  For this long after a waiter adds an item or opens an order, they can take it back
                  themselves without a supervisor's PIN, if nothing is paid and the kitchen hasn't started.
                  The kitchen still gets a cancellation slip. Anyone else, or the same waiter later, needs a PIN. Set 0 to always require one.
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Receipt Bank Details */}
          <Card>
            <CardHeader>
              <CardTitle>Receipt Bank Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Shown on the printed pro forma receipt so guests can pay by transfer. Separate from your Paystack
                payout account — this is just what gets read out or printed for a customer.
              </p>

              <div className="space-y-2">
                <Label htmlFor="receiptBankName">Bank Name</Label>
                <Input
                  id="receiptBankName"
                  placeholder="e.g. Moniepoint"
                  {...register('receiptBankName')}
                  error={errors.receiptBankName?.message}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="receiptBankAccountNumber">Account Number</Label>
                <Input
                  id="receiptBankAccountNumber"
                  placeholder="e.g. 8254866750"
                  {...register('receiptBankAccountNumber')}
                  error={errors.receiptBankAccountNumber?.message}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="receiptBankAccountName">Account Name</Label>
                <Input
                  id="receiptBankAccountName"
                  placeholder="e.g. CleanTex Ltd"
                  {...register('receiptBankAccountName')}
                  error={errors.receiptBankAccountName?.message}
                />
              </div>
            </CardContent>
          </Card>

          {/* Receipt Message */}
          <Card>
            <CardHeader>
              <CardTitle>Receipt Message</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Label htmlFor="receiptFooterMessage">Closing Message</Label>
              <Input
                id="receiptFooterMessage"
                maxLength={200}
                placeholder={DEFAULT_FOOTER_MESSAGE}
                {...register('receiptFooterMessage')}
                error={errors.receiptFooterMessage?.message}
              />
              <p className="text-xs text-muted-foreground">
                Printed near the bottom of bills and receipts. Leave blank to print "{DEFAULT_FOOTER_MESSAGE}"
              </p>
            </CardContent>
          </Card>

          {/* Actions */}
          <div className="flex gap-3">
            <Button type="submit" isLoading={updateMutation.isPending}>
              Save Changes
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
