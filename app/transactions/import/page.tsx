"use client"

import { AlertCircle, Check, FileUp, Trash2, X } from "lucide-react"
import Link from "next/link"
import * as React from "react"

import { PageHeader } from "@/components/page-header"
import { TransferImportReview } from "@/components/transactions/transfer-import-review"
import { AccessibleField } from "@/components/ui/accessible-field"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/use-toast"
import { useUsageTask } from "@/components/usage-analytics"
import {
  parseGrupoMutual,
  parseBacCredomatic,
  type ParsedTransaction,
  type CurrencyCode,
} from "@/lib/bank-import"
import { formatCurrency } from "@/lib/currency-formatter"
import { formatIsoDateOnly } from "@/lib/date-only"
import { importFingerprint, readImportJournal, writeImportReceipt } from "@/lib/import-batch"
import {
  canMarkTransfer,
  importMarkedTransfer,
  importMovementHref,
  loadTransferImportDrafts,
  readCreatedMovementId,
  storeTransferImportDrafts,
  type TransferImportDrafts,
} from "@/lib/import-transfer-row"
import { TransferRequestError } from "@/lib/imported-transfer-api"
import { sumMoney } from "@/lib/money"
import { readPublicError } from "@/lib/public-error"
import { fetchAutoAssignmentRules, type AutoAssignmentRule } from "@/lib/settings-api"
import {
  buildTransactionImportPayload,
  getImportRowValidationError,
} from "@/lib/transaction-import-helpers"
import { secureUuid } from "@/lib/uuid"

type TransactionType = ParsedTransaction["type"]

type BankFormat = "grupo-mutual" | "bac-credomatic"
const API_BASE_URL = "/api"
const CURRENT_USER_ID = 1

function matchesAutoAssignmentRule(description: string, rule: AutoAssignmentRule) {
  const candidate = description.trim().toUpperCase()
  const pattern = rule.pattern.trim().toUpperCase()

  if (!candidate || !pattern) return false

  switch (rule.matchType) {
    case "CONTAINS":
      return candidate.includes(pattern)
    case "STARTS_WITH":
      return candidate.startsWith(pattern)
    case "ENDS_WITH":
      return candidate.endsWith(pattern)
    case "EXACT":
      return candidate === pattern
    case "REGEX":
      try {
        return new RegExp(rule.pattern, "i").test(description)
      } catch {
        return false
      }
    default:
      return false
  }
}

function applyAutoAssignmentRules(transactions: ParsedTransaction[], rules: AutoAssignmentRule[]) {
  const orderedRules = rules
    .filter((rule) => rule.isActive)
    .slice()
    .sort((a, b) => a.priority - b.priority || a.id - b.id)

  return transactions.map((transaction) => {
    const matchedRule = orderedRules.find((rule) =>
      matchesAutoAssignmentRule(transaction.description, rule),
    )

    if (!matchedRule) return transaction

    const matchedAccountId = matchedRule.accountId ?? matchedRule.accountEnvelopeAccountId

    return {
      ...transaction,
      accountId: matchedAccountId ? String(matchedAccountId) : transaction.accountId,
      envelopeId: matchedRule.accountEnvelopeId
        ? String(matchedRule.accountEnvelopeId)
        : transaction.envelopeId,
      appliedRuleName: matchedRule.pattern,
    }
  })
}

function getAccountsForTransaction(
  transaction: ParsedTransaction,
  accounts: { id: number; name: string; currency: string; active: boolean }[],
) {
  return accounts.filter(
    (account) =>
      account.active && account.currency.toUpperCase() === transaction.currency.toUpperCase(),
  )
}

export default function ImportTransactionsPage() {
  const lock = React.useRef(false)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [results, setResults] = React.useState<Record<string, string>>({})
  const [reviewed, setReviewed] = React.useState<Set<string>>(new Set())
  const [bulkAccount, setBulkAccount] = React.useState("")
  const [bulkEnvelope, setBulkEnvelope] = React.useState("")
  const [bulkType, setBulkType] = React.useState("EXPENSE")
  const [confirmation, setConfirmation] = React.useState(false)
  const [bankFormat, setBankFormat] = React.useState<BankFormat>("grupo-mutual")
  const [transferDrafts, setTransferDrafts] = React.useState<TransferImportDrafts>({})
  const transferDraftsRef = React.useRef<TransferImportDrafts>({})
  const transferReviewTrigger = React.useRef<HTMLButtonElement>(null)
  const restoredAccountIds = React.useRef<string[]>([])
  const [transferReview, setTransferReview] = React.useState<ParsedTransaction | null>(null)
  const [existingRows, setExistingRows] = React.useState<Record<string, number>>({})
  const [bacCurrency, setBacCurrency] = React.useState<CurrencyCode>("CRC")
  const [rawData, setRawData] = React.useState("")
  const [draftTransactions, setTransactions] = React.useState<ParsedTransaction[]>([])
  const [failedRead, setFailedRead] = React.useState(0)
  const [isProcessed, setIsProcessed] = React.useState(false)
  const usage = useUsageTask("import", isProcessed)
  const [isImporting, setIsImporting] = React.useState(false)
  const [importError, setImportError] = React.useState<string | null>(null)
  const [autoAssignmentRules, setAutoAssignmentRules] = React.useState<AutoAssignmentRule[]>([])

  function saveTransferDrafts(next: TransferImportDrafts) {
    storeTransferImportDrafts(next)
    transferDraftsRef.current = next
    setTransferDrafts(next)
  }

  React.useEffect(() => {
    try {
      const restored = loadTransferImportDrafts()
      transferDraftsRef.current = restored
      // eslint-disable-next-line react-hooks/set-state-in-effect -- The browser stores marked rows for recovery after a reload.
      setTransferDrafts(restored)
      const rows = Object.values(restored)
        .filter((entry) => !entry.receiptId)
        .map((entry) => entry.row)
      if (rows.length) {
        restoredAccountIds.current = [
          ...new Set(rows.map(({ accountId }) => accountId).filter(Boolean)),
        ]
        setTransactions(rows)
        setIsProcessed(true)
      }
    } catch {
      setImportError("No se pudieron recuperar las transferencias pendientes de esta pestaña.")
    }
  }, [])

  React.useEffect(() => {
    const entries = Object.entries(transferDrafts)
    if (!entries.some(([, entry]) => !entry.sent)) return
    const rows = new Map(draftTransactions.map((row) => [row.id, row]))
    try {
      const updated = Object.fromEntries(
        entries.map(([id, entry]) => [
          id,
          !entry.sent && rows.has(id) ? { ...entry, row: rows.get(id)! } : entry,
        ]),
      )
      storeTransferImportDrafts(updated)
      transferDraftsRef.current = updated
    } catch {
      // Marking and sending require a successful durable write.
    }
  }, [draftTransactions, transferDrafts])

  // Accounts and envelopes state
  const [accounts, setAccounts] = React.useState<
    { id: number; name: string; currency: string; active: boolean }[]
  >([])
  const [accountsLoading, setAccountsLoading] = React.useState(false)
  const [envelopesByAccount, setEnvelopesByAccount] = React.useState<
    Record<string, { id: number; name: string; categoryId: number }[]>
  >({})
  const [envelopesLoading, setEnvelopesLoading] = React.useState<Record<string, boolean>>({})

  const activeAccounts = React.useMemo(
    () => accounts.filter((account) => account.active),
    [accounts],
  )
  const syncTransactionStatuses = React.useCallback(
    (rows: ParsedTransaction[]): ParsedTransaction[] =>
      rows.map((row) => {
        if (row.status === "error") return row

        const validationError = getImportRowValidationError(row, activeAccounts, envelopesByAccount)

        return {
          ...row,
          status: validationError ? ("warning" as const) : ("valid" as const),
          statusMessage: validationError ?? undefined,
        }
      }),
    [activeAccounts, envelopesByAccount],
  )

  const transactions = React.useMemo(
    () => syncTransactionStatuses(draftTransactions),
    [draftTransactions, syncTransactionStatuses],
  )
  const importCandidates = React.useMemo(
    () =>
      transactions.filter(
        (transaction) => transaction.status !== "error" && !results[transaction.id],
      ),
    [transactions, results],
  )
  const importableTransactions = React.useMemo(
    () =>
      importCandidates.filter(
        (transaction) =>
          transferDrafts[transaction.id]?.sent ||
          !getImportRowValidationError(transaction, activeAccounts, envelopesByAccount),
      ),
    [activeAccounts, envelopesByAccount, importCandidates, transferDrafts],
  )

  // Fetch accounts on mount
  React.useEffect(() => {
    const fetchAccounts = async () => {
      try {
        setAccountsLoading(true)
        const res = await fetch(`${API_BASE_URL}/accounts`, {
          headers: { Accept: "application/json" },
        })
        if (!res.ok) throw new Error("No pudimos cargar las cuentas. Vuelve a intentar.")
        const data = (await res.json()) as {
          id: number
          name: string
          currency: string
          is_active: number
        }[]
        setAccounts(
          data.map((account) => ({
            id: account.id,
            name: account.name,
            currency: account.currency,
            active: account.is_active === 1,
          })),
        )
      } catch (e) {
        const message =
          e instanceof Error ? e.message : "No pudimos cargar las cuentas. Vuelve a intentar."
        setImportError(message)
      } finally {
        setAccountsLoading(false)
      }
    }

    fetchAccounts()
  }, [])

  React.useEffect(() => {
    const loadRules = async () => {
      try {
        const rules = await fetchAutoAssignmentRules()
        setAutoAssignmentRules(rules.filter((rule) => rule.isActive))
      } catch {
        // Rules are assistive only; importing should still work if they cannot be loaded.
      }
    }

    void loadRules()
  }, [])

  const fetchEnvelopes = React.useCallback(
    async (accountId: string) => {
      if (!accountId || envelopesByAccount[accountId] || envelopesLoading[accountId]) return

      setEnvelopesLoading((prev) => ({ ...prev, [accountId]: true }))
      try {
        const res = await fetch(
          `${API_BASE_URL}/reports/envelope-balances?accountId=${accountId}`,
          { headers: { Accept: "application/json" } },
        )
        if (!res.ok) throw new Error("No pudimos cargar los sobres. Vuelve a intentar.")
        const data = (await res.json()) as {
          envelopeId: number
          categoryId: number
          categoryName: string
        }[]
        setEnvelopesByAccount((prev) => ({
          ...prev,
          [accountId]: data.map((env) => ({
            id: env.envelopeId,
            categoryId: env.categoryId,
            name: env.categoryName,
          })),
        }))
      } catch (e) {
        const message =
          e instanceof Error ? e.message : "No pudimos cargar los sobres. Vuelve a intentar."
        setImportError(message)
      } finally {
        setEnvelopesLoading((prev) => ({ ...prev, [accountId]: false }))
      }
    },
    [envelopesByAccount, envelopesLoading],
  )

  React.useEffect(() => {
    const ids = restoredAccountIds.current
    restoredAccountIds.current = []
    for (const id of ids) void fetchEnvelopes(id)
  }, [fetchEnvelopes])

  const showReadError = React.useCallback((message: HTMLParagraphElement | null) => {
    message?.scrollIntoView({ block: "center" })
  }, [])

  const handleProcess = () => {
    if (!rawData.trim()) return

    let parsed: ParsedTransaction[] = []
    if (bankFormat === "grupo-mutual") {
      parsed = parseGrupoMutual(rawData)
    } else {
      parsed = parseBacCredomatic(rawData, bacCurrency)
    }

    const withRules = applyAutoAssignmentRules(parsed, autoAssignmentRules)
    const matchedAccountIds = Array.from(
      new Set(withRules.map((transaction) => transaction.accountId).filter(Boolean)),
    )
    matchedAccountIds.forEach((accountId) => {
      void fetchEnvelopes(accountId)
    })

    if (lock.current || Object.keys(results).length) return
    const recoverable = Object.values(transferDraftsRef.current)
      .filter((entry) => !entry.receiptId)
      .map((entry) => entry.row)
    setSelected(new Set())
    setReviewed(new Set())
    setConfirmation(false)
    setTransactions([...recoverable, ...withRules])
    setFailedRead(parsed.length ? 0 : (attempt) => attempt + 1)
    setIsProcessed(parsed.length > 0 || recoverable.length > 0)
    setImportError(null)
  }

  const handleClear = () => {
    if (lock.current) return
    try {
      saveTransferDrafts(
        Object.fromEntries(
          Object.entries(transferDraftsRef.current).filter(([, entry]) => entry.sent),
        ),
      )
    } catch {
      setImportError("No se pudo guardar el estado de las transferencias.")
      return
    }
    setExistingRows({})
    setResults({})
    setReviewed(new Set())
    setSelected(new Set())
    setConfirmation(false)
    setRawData("")
    setFailedRead(0)
    const recoverable = Object.values(transferDraftsRef.current)
      .filter((entry) => !entry.receiptId)
      .map((entry) => entry.row)
    setTransactions(recoverable)
    setIsProcessed(recoverable.length > 0)
    setImportError(null)
  }

  const updateTransaction = (id: string, field: keyof ParsedTransaction, value: string) => {
    if (lock.current || results[id] || transferDraftsRef.current[id]?.sent) return
    setConfirmation(false)
    setTransactions((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t

        const updated = { ...t, [field]: value }
        if (field === "type")
          updated.amount = value === "EXPENSE" ? -Math.abs(t.amount) : Math.abs(t.amount)

        // If account changed, reset envelope and fetch new ones
        if (field === "accountId") {
          updated.envelopeId = ""
          if (value) {
            fetchEnvelopes(value)
          }
        }

        const validationError = getImportRowValidationError(
          updated,
          activeAccounts,
          envelopesByAccount,
        )
        updated.status = validationError ? "warning" : "valid"
        updated.statusMessage = validationError ?? undefined

        return updated
      }),
    )
  }

  const removeTransaction = (id: string) => {
    if (transferDraftsRef.current[id]?.sent || lock.current) return
    if (transferDraftsRef.current[id]) {
      try {
        const next = { ...transferDraftsRef.current }
        delete next[id]
        saveTransferDrafts(next)
      } catch {
        setImportError("No se pudo quitar la transferencia pendiente.")
        return
      }
    }
    setTransactions((prev) => prev.filter((t) => t.id !== id))
  }

  const markTransfer = (row: ParsedTransaction, allowSimilar: boolean) => {
    if (lock.current) return
    try {
      const drafts = transferDraftsRef.current
      const current = drafts[row.id]
      saveTransferDrafts({
        ...drafts,
        [row.id]: current
          ? {
              ...current,
              row: current.sent ? current.row : row,
              similarDecisionKey: allowSimilar ? importFingerprint(row) : undefined,
            }
          : {
              row,
              requestId: secureUuid(),
              bankFormat,
              similarDecisionKey: allowSimilar ? importFingerprint(row) : undefined,
              sent: false,
            },
      })
      setResults((previous) => {
        const next = { ...previous }
        delete next[row.id]
        return next
      })
      setConfirmation(false)
      setTransferReview(null)
    } catch {
      setImportError("No se pudo guardar la marca en esta pestaña.")
      setTransferReview(null)
    }
  }

  // Summary counts
  const totalCount = transactions.length
  const validCount = importableTransactions.length
  const warningCount = transactions.filter((t) => t.status === "warning").length
  const errorCount = transactions.filter((t) => t.status === "error").length
  const importableCount = importableTransactions.length

  const handleImport = async () => {
    if (lock.current || importableTransactions.length === 0) return
    if (!confirmation) {
      setConfirmation(true)
      return
    }
    lock.current = true
    usage.submit()

    setIsImporting(true)
    setImportError(null)

    let successCount = 0
    let failedCount = 0
    let uncertainCount = 0
    let blockedCount = 0

    for (const transaction of importableTransactions) {
      if (results[transaction.id]) continue
      const key = importFingerprint(transaction)
      const marked = transferDraftsRef.current[transaction.id]
      try {
        const receipt = readImportJournal()[key]
        const sibling = transactions.some(
          (row) => row.id !== transaction.id && importFingerprint(row) === key,
        )
        if (
          !marked &&
          ((receipt && receipt !== "rejected") || sibling) &&
          !reviewed.has(transaction.id)
        ) {
          blockedCount += 1
          setResults((current) => ({
            ...current,
            [transaction.id]:
              receipt === "pending"
                ? "Resultado incierto: revisa Movimientos antes de decidir."
                : "Coincidencia pendiente de revisión: no se envió.",
          }))
          continue
        }
        writeImportReceipt(key, "pending")
      } catch {
        blockedCount += 1
        setResults((current) => ({
          ...current,
          [transaction.id]: "No se pudo verificar el registro de intentos. No se envió.",
        }))
        continue
      }
      const validationError = getImportRowValidationError(
        transaction,
        activeAccounts,
        envelopesByAccount,
      )
      if (validationError && !marked?.sent) {
        failedCount += 1
        continue
      }

      try {
        if (marked) {
          const attempt = { ...marked, row: marked.sent ? marked.row : transaction, sent: true }
          saveTransferDrafts({ ...transferDraftsRef.current, [transaction.id]: attempt })
          const movementId = await importMarkedTransfer(attempt, CURRENT_USER_ID)
          saveTransferDrafts({
            ...transferDraftsRef.current,
            [transaction.id]: { ...attempt, receiptId: movementId },
          })
          setResults((current) => ({ ...current, [transaction.id]: `Importado · #${movementId}` }))
          successCount += 1
          try {
            writeImportReceipt(key, "confirmed")
          } catch {
            // The marked transfer already has a durable server receipt.
          }
          continue
        }
        const payload = buildTransactionImportPayload(transaction, CURRENT_USER_ID)
        const res = await fetch(`${API_BASE_URL}/transactions`, {
          method: "POST",
          signal: AbortSignal.timeout(20_000),
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        })

        if (!res.ok) {
          await readPublicError(
            res,
            "No pudimos importar el movimiento. Revisa sus datos y vuelve a intentar.",
          )
          if (res.status < 500) writeImportReceipt(key, "rejected")
          else uncertainCount += 1
          setResults((current) => ({
            ...current,
            [transaction.id]:
              res.status >= 500
                ? "Resultado incierto: revisa Movimientos."
                : "Rechazado: corrige los datos antes de reintentar.",
          }))
          failedCount += 1
          continue
        }

        const movementId = readCreatedMovementId(await res.json())
        writeImportReceipt(key, "confirmed")
        setResults((current) => ({ ...current, [transaction.id]: `Importado · #${movementId}` }))
        successCount += 1
      } catch (error) {
        const similar = marked && error instanceof TransferRequestError && error.status === 409
        const rejected = marked && error instanceof TransferRequestError && error.status < 500
        if (!rejected) uncertainCount += 1
        setResults((current) => ({
          ...current,
          [transaction.id]: similar
            ? "Hay un movimiento similar. Revisa la transferencia antes de continuar."
            : rejected
              ? "No se pudo importar la transferencia. Revisa el movimiento antes de reintentar."
              : "Resultado incierto: revisa Movimientos antes de decidir.",
        }))
        failedCount += 1
      }
    }

    if (uncertainCount > 0) usage.finish("uncertain")
    else if (successCount > 0)
      usage.finish(failedCount > 0 || blockedCount > 0 ? "partial" : "completed")
    else usage.error(blockedCount > 0 ? "local" : "rejected")
    lock.current = false
    setIsImporting(false)

    if (successCount === 0) {
      setConfirmation(false)
      const summary = `Se importaron 0 movimientos; ${failedCount} pendientes`
      setImportError(summary)
      toast({
        title: "No se completó la importación",
        description: summary,
        variant: "destructive",
      })
      return
    }

    const description =
      failedCount === 0
        ? `${successCount} movimientos importados correctamente`
        : `Se importaron ${successCount} movimientos; ${failedCount} pendientes`

    toast({
      title: failedCount === 0 ? "Importación completa" : "Importación con pendientes",
      description,
      variant: failedCount === 0 ? "default" : "destructive",
    })
    setConfirmation(false)
  }

  return (
    <div className="marea-surface min-w-0 space-y-6 rounded-2xl bg-background p-3 [overflow-wrap:anywhere] sm:p-5">
      <p className="rounded-2xl bg-primary p-5 text-primary-foreground">
        1 · Pegar → 2 · Revisar y asignar → 3 · Confirmar resultados
      </p>
      {/* Header */}
      <PageHeader
        title={<>Importar movimientos</>}
        description={
          <>Pega los movimientos de tu banco, revísalos y asígnalos a tus cuentas y sobres.</>
        }
        actionsLabel="Acciones de importar movimientos"
      ></PageHeader>

      {transferReview && (
        <TransferImportReview
          row={transferReview}
          userId={CURRENT_USER_ID}
          onClose={() => setTransferReview(null)}
          onMark={(allowSimilar) => markTransfer(transferReview, allowSimilar)}
          onExisting={(movementId) => {
            const drafts = transferDraftsRef.current
            if (drafts[transferReview.id] && !drafts[transferReview.id].sent) {
              try {
                const next = { ...drafts }
                delete next[transferReview.id]
                saveTransferDrafts(next)
              } catch {
                setImportError("No se pudo quitar la marca de transferencia.")
              }
            }
            setExistingRows((previous) => ({ ...previous, [transferReview.id]: movementId }))
            setResults((previous) => ({
              ...previous,
              [transferReview.id]: `Existente · #${movementId}`,
            }))
            setTransferReview(null)
          }}
          returnFocus={transferReviewTrigger}
        />
      )}
      {Object.values(transferDrafts).some((draft) => draft.receiptId) && (
        <section
          aria-label="Recibos de transferencias importadas"
          className="space-y-2 rounded-lg border px-4 py-3"
        >
          <h2 className="text-base font-semibold">Transferencias importadas</h2>
          <ul className="divide-y">
            {Object.values(transferDrafts).flatMap(({ row, receiptId }) =>
              receiptId
                ? [
                    <li
                      key={receiptId}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                        {row.description} · #{receiptId}
                      </span>
                      <Button asChild variant="outline">
                        <Link href={importMovementHref(receiptId)}>
                          Revisar vínculo #{receiptId}
                        </Link>
                      </Button>
                    </li>,
                  ]
                : [],
            )}
          </ul>
        </section>
      )}

      {/* Import Error */}
      {importError && (
        <Alert className="border-destructive/50 bg-destructive/5">
          <AlertCircle className="h-4 w-4 text-destructive" />
          <AlertDescription className="text-sm">{importError}</AlertDescription>
        </Alert>
      )}

      {/* Top Section - Import Controls */}
      <Card>
        <CardHeader>
          <CardTitle>Preparar importación</CardTitle>
          <CardDescription>
            Elige el formato del banco y pega los movimientos copiados
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-3 sm:px-3">
          <fieldset
            disabled={isImporting || Object.keys(results).length > 0}
            className="min-w-0 space-y-4"
          >
            <div className="flex flex-wrap items-end gap-4">
              <AccessibleField className="w-64 min-w-0 max-w-full space-y-2">
                <Label className="text-sm font-medium">Formato del banco</Label>
                <Select
                  value={bankFormat}
                  onValueChange={(v) => {
                    setFailedRead(0)
                    setBankFormat(v as BankFormat)
                  }}
                >
                  <SelectTrigger className="w-full min-w-0 whitespace-normal [&_[data-slot=select-value]]:line-clamp-none [&_[data-slot=select-value]]:min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="grupo-mutual">Grupo Mutual</SelectItem>
                    <SelectItem value="bac-credomatic">BAC Credomatic</SelectItem>
                  </SelectContent>
                </Select>
              </AccessibleField>
              {bankFormat === "bac-credomatic" && (
                <AccessibleField className="w-52 min-w-0 max-w-full space-y-2">
                  <Label className="text-sm font-medium">Moneda de BAC</Label>
                  <Select
                    value={bacCurrency}
                    onValueChange={(v) => setBacCurrency(v as CurrencyCode)}
                  >
                    <SelectTrigger className="w-full min-w-0 whitespace-normal [&_[data-slot=select-value]]:line-clamp-none [&_[data-slot=select-value]]:min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CRC">CRC</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </AccessibleField>
              )}
              <div className="flex min-w-0 max-w-full flex-wrap gap-2 [overflow-wrap:anywhere]">
                <Button
                  aria-label="Procesar movimientos"
                  className="flex-wrap"
                  onClick={handleProcess}
                  disabled={!rawData.trim()}
                >
                  <FileUp className="mr-2 h-4 w-4" />
                  Procesar
                </Button>
                <Button variant="outline" onClick={handleClear}>
                  Limpiar
                </Button>
              </div>
            </div>

            {failedRead > 0 && (
              <p
                key={failedRead}
                role="alert"
                ref={showReadError}
                className="text-sm font-medium text-destructive"
              >
                No pudimos reconocer movimientos. Revisa el formato del banco y el texto.
              </p>
            )}
            <AccessibleField className="space-y-2">
              <Label className="text-sm font-medium">Pegar movimientos</Label>
              <Textarea
                placeholder={
                  bankFormat === "grupo-mutual"
                    ? "Pega los movimientos de Grupo Mutual...\n\nEjemplo:\n15/03/2026\n11:22:40 PM\nPAGO INTERESES\n₡7,379.25\n₡25,307,671.77"
                    : "Pega los movimientos de BAC Credomatic...\nPrimero elige la moneda de BAC arriba.\n\nEjemplo:\n02/03/2026\t30100000\tCOMERCIAL LA GUARIA\t2,300.00\t0.00\t114,501.92"
                }
                value={rawData}
                onChange={(e) => {
                  setFailedRead(0)
                  setRawData(e.target.value)
                }}
                aria-invalid={failedRead > 0 || undefined}
                className="min-h-[200px] font-mono text-sm"
              />
            </AccessibleField>
          </fieldset>
        </CardContent>
      </Card>

      {Object.keys(results).length > 0 && (
        <Button variant="outline" disabled={isImporting} onClick={handleClear}>
          Nuevo lote
        </Button>
      )}
      {/* Bottom Section - Parsed Transactions */}
      {isProcessed && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Revisión de movimientos</CardTitle>
                <CardDescription>
                  Revisa y edita los movimientos antes de importarlos
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary" className="gap-1">
                  Total: {totalCount}
                </Badge>
                <Badge className="gap-1 bg-success/10 text-success hover:bg-success/20">
                  <Check className="h-3 w-3" />
                  Válidos: {validCount}
                </Badge>
                <Badge className="gap-1 bg-warning/10 text-warning hover:bg-warning/20">
                  <AlertCircle className="h-3 w-3" />
                  Pendientes de completar: {warningCount}
                </Badge>
                <Badge className="gap-1 bg-error/10 text-error hover:bg-error/20">
                  <X className="h-3 w-3" />
                  Errores: {errorCount}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <fieldset
              disabled={isImporting}
              className="mb-5 flex min-w-0 flex-wrap items-end gap-3 rounded-xl border p-4"
            >
              <legend className="px-2 font-semibold">
                Asignación masiva · {selected.size} seleccionados
              </legend>
              <AccessibleField>
                <Label htmlFor="bulk-account">Cuenta para selección</Label>
                <select
                  id="bulk-account"
                  className="min-h-11 max-w-full rounded border bg-card p-2"
                  value={bulkAccount}
                  onChange={(e) => {
                    setBulkAccount(e.target.value)
                    setBulkEnvelope("")
                    if (e.target.value) void fetchEnvelopes(e.target.value)
                  }}
                >
                  <option value="">Elegir cuenta</option>
                  {activeAccounts.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} · {row.currency}
                    </option>
                  ))}
                </select>
              </AccessibleField>
              <AccessibleField>
                <Label htmlFor="bulk-envelope">Sobre para selección</Label>
                <select
                  id="bulk-envelope"
                  className="min-h-11 max-w-full rounded border bg-card p-2"
                  value={bulkEnvelope}
                  onChange={(e) => setBulkEnvelope(e.target.value)}
                >
                  <option value="">Sin cambiar sobre</option>
                  {(envelopesByAccount[bulkAccount] ?? []).map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </AccessibleField>
              <AccessibleField>
                <Label htmlFor="bulk-type">Tipo para selección</Label>
                <select
                  id="bulk-type"
                  className="min-h-11 rounded border bg-card p-2"
                  value={bulkType}
                  onChange={(e) => setBulkType(e.target.value)}
                >
                  <option value="EXPENSE">Gasto</option>
                  <option value="INCOME">Ingreso</option>
                </select>
              </AccessibleField>
              <Button
                variant="outline"
                disabled={!selected.size || !bulkAccount}
                onClick={() => {
                  const account = activeAccounts.find((row) => String(row.id) === bulkAccount)
                  const skipped = transactions.filter(
                    (row) =>
                      selected.has(row.id) &&
                      !results[row.id] &&
                      !transferDrafts[row.id]?.sent &&
                      (!account || account.currency !== row.currency || row.status === "error"),
                  ).length
                  setTransactions((current) =>
                    syncTransactionStatuses(
                      current.map((row) => {
                        if (
                          !selected.has(row.id) ||
                          results[row.id] ||
                          transferDrafts[row.id]?.sent
                        )
                          return row
                        if (
                          !account ||
                          account.currency !== row.currency ||
                          row.status === "error"
                        ) {
                          return row
                        }
                        return {
                          ...row,
                          accountId: bulkAccount,
                          envelopeId: bulkEnvelope,
                          type: bulkType as TransactionType,
                          amount:
                            bulkType === "EXPENSE" ? -Math.abs(row.amount) : Math.abs(row.amount),
                        }
                      }),
                    ),
                  )
                  setConfirmation(false)
                  setImportError(
                    skipped ? `Se conservaron ${skipped} filas incompatibles o inválidas.` : null,
                  )
                }}
              >
                Aplicar a compatibles
              </Button>
            </fieldset>
            {transactions.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <AlertCircle className="h-12 w-12 mb-4" />
                <p>Sin movimientos para revisar.</p>
              </div>
            ) : (
              <ScrollArea className="h-[400px]">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Selección</TableHead>
                      <TableHead className="w-[100px]">Fecha</TableHead>
                      <TableHead className="min-w-[200px]">Descripción</TableHead>
                      <TableHead className="w-[120px] text-right">Importe</TableHead>
                      <TableHead className="w-[160px]">Cuenta</TableHead>
                      <TableHead className="w-[160px]">Sobre</TableHead>
                      <TableHead className="w-[100px]">Tipo</TableHead>
                      <TableHead className="w-[120px]">Estado</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactions.map((transaction, index) => (
                      <TableRow key={transaction.id}>
                        <TableCell>
                          <input
                            type="checkbox"
                            aria-label={`Seleccionar movimiento ${index + 1}`}
                            checked={selected.has(transaction.id)}
                            disabled={
                              isImporting ||
                              !!results[transaction.id] ||
                              transferDrafts[transaction.id]?.sent
                            }
                            onChange={(event) =>
                              setSelected((current) => {
                                const next = new Set(current)
                                if (event.target.checked) next.add(transaction.id)
                                else next.delete(transaction.id)
                                return next
                              })
                            }
                          />
                        </TableCell>
                        <TableCell className="font-medium">
                          {formatIsoDateOnly(transaction.date)}
                        </TableCell>
                        <TableCell
                          className="max-w-[300px] whitespace-normal break-words"
                          title={transaction.description}
                        >
                          <div className="space-y-1">
                            <div>{transaction.description}</div>
                            {transaction.appliedRuleName && (
                              <div className="text-xs text-muted-foreground">
                                Regla automática: {transaction.appliedRuleName}
                              </div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell
                          className={`text-right font-mono ${
                            transaction.amount < 0 ? "text-error" : "text-success"
                          }`}
                        >
                          {formatCurrency(transaction.amount, transaction.currency)}
                        </TableCell>
                        <TableCell>
                          <Select
                            value={transaction.accountId}
                            onValueChange={(v) => updateTransaction(transaction.id, "accountId", v)}
                            disabled={
                              accountsLoading ||
                              isImporting ||
                              !!results[transaction.id] ||
                              transferDrafts[transaction.id]?.sent
                            }
                          >
                            <SelectTrigger
                              className="h-8"
                              aria-label={`Cuenta del movimiento ${index + 1}`}
                              aria-describedby={
                                transaction.statusMessage
                                  ? `import-row-${transaction.id}-reason`
                                  : undefined
                              }
                            >
                              <SelectValue placeholder="Elige una opción…" />
                            </SelectTrigger>
                            <SelectContent>
                              {getAccountsForTransaction(transaction, activeAccounts).map(
                                (account) => (
                                  <SelectItem key={account.id} value={account.id.toString()}>
                                    {account.name} ({account.currency})
                                  </SelectItem>
                                ),
                              )}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell>
                          <Select
                            value={transaction.envelopeId}
                            onValueChange={(v) =>
                              updateTransaction(transaction.id, "envelopeId", v)
                            }
                            disabled={
                              isImporting ||
                              !!results[transaction.id] ||
                              transferDrafts[transaction.id]?.sent ||
                              !transaction.accountId ||
                              envelopesLoading[transaction.accountId]
                            }
                          >
                            <SelectTrigger
                              className="h-8"
                              aria-label={`Sobre del movimiento ${index + 1}`}
                              aria-describedby={
                                transaction.statusMessage
                                  ? `import-row-${transaction.id}-reason`
                                  : undefined
                              }
                            >
                              <SelectValue placeholder="Elige una opción…" />
                            </SelectTrigger>
                            <SelectContent>
                              {(envelopesByAccount[transaction.accountId] || []).map((envelope) => (
                                <SelectItem key={envelope.id} value={envelope.id.toString()}>
                                  {envelope.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell>
                          <Select
                            value={transaction.type}
                            disabled={
                              isImporting ||
                              !!results[transaction.id] ||
                              transferDrafts[transaction.id]?.sent
                            }
                            onValueChange={(v) =>
                              updateTransaction(transaction.id, "type", v as TransactionType)
                            }
                          >
                            <SelectTrigger
                              className="h-8"
                              aria-label={`Tipo del movimiento ${index + 1}`}
                              aria-describedby={
                                transaction.statusMessage
                                  ? `import-row-${transaction.id}-reason`
                                  : undefined
                              }
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="EXPENSE">Gasto</SelectItem>
                              <SelectItem value="INCOME">Ingreso</SelectItem>
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell>
                          {results[transaction.id] && (
                            <div className="space-y-2 whitespace-normal">
                              <p role="status">{results[transaction.id]}</p>
                              {existingRows[transaction.id] && (
                                <Link
                                  className="underline"
                                  href={importMovementHref(existingRows[transaction.id])}
                                >
                                  Abrir movimiento existente
                                </Link>
                              )}
                              {!results[transaction.id].startsWith("Importado") &&
                                !existingRows[transaction.id] &&
                                !transferDrafts[transaction.id] && (
                                  <Button
                                    variant="outline"
                                    disabled={isImporting}
                                    onClick={() => {
                                      setReviewed(
                                        (current) => new Set([...current, transaction.id]),
                                      )
                                      setResults((current) => {
                                        const next = { ...current }
                                        delete next[transaction.id]
                                        return next
                                      })
                                      setConfirmation(false)
                                    }}
                                  >
                                    Revisé Movimientos: autorizar otro intento
                                  </Button>
                                )}
                            </div>
                          )}
                          {(canMarkTransfer(transaction) || transferDrafts[transaction.id]?.sent) &&
                            !transferDrafts[transaction.id]?.receiptId &&
                            !existingRows[transaction.id] &&
                            (!results[transaction.id] || transferDrafts[transaction.id]) && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                {transferDrafts[transaction.id] && (
                                  <Badge variant="secondary">
                                    Transferencia pendiente de vincular
                                  </Badge>
                                )}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  disabled={isImporting}
                                  onClick={(event) => {
                                    transferReviewTrigger.current = event.currentTarget
                                    setTransferReview(transaction)
                                  }}
                                  aria-label={`Revisar transferencia del movimiento ${index + 1}`}
                                >
                                  Revisar transferencia
                                </Button>
                                {transferDrafts[transaction.id] &&
                                  !transferDrafts[transaction.id].sent && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      disabled={isImporting}
                                      onClick={() => {
                                        try {
                                          const next = { ...transferDraftsRef.current }
                                          delete next[transaction.id]
                                          saveTransferDrafts(next)
                                          setConfirmation(false)
                                        } catch {
                                          setImportError(
                                            "No se pudo quitar la marca de transferencia.",
                                          )
                                        }
                                      }}
                                    >
                                      Quitar marca
                                    </Button>
                                  )}
                                {results[transaction.id]?.startsWith("Resultado incierto") &&
                                  transferDrafts[transaction.id]?.sent && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      disabled={isImporting}
                                      onClick={() => {
                                        setResults((previous) => {
                                          const next = { ...previous }
                                          delete next[transaction.id]
                                          return next
                                        })
                                        setConfirmation(false)
                                      }}
                                    >
                                      Reintentar misma fila
                                    </Button>
                                  )}
                              </div>
                            )}
                          {transaction.status === "valid" && !results[transaction.id] && (
                            <Badge className="bg-success/10 text-success hover:bg-success/20">
                              <Check className="mr-1 h-3 w-3" />
                              Válido
                            </Badge>
                          )}
                          {transaction.status === "warning" && (
                            <Badge className="bg-warning/10 text-warning hover:bg-warning/20">
                              <AlertCircle className="mr-1 h-3 w-3" />
                              Pendiente
                            </Badge>
                          )}
                          {transaction.status === "error" && (
                            <Badge
                              className="bg-error/10 text-error hover:bg-error/20"
                              title={transaction.statusMessage}
                            >
                              <X className="mr-1 h-3 w-3" />
                              Error
                            </Badge>
                          )}
                          {transaction.statusMessage && (
                            <p
                              id={`import-row-${transaction.id}-reason`}
                              className="mt-2 min-w-48 whitespace-normal text-sm leading-relaxed"
                            >
                              {transaction.statusMessage}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            disabled={
                              isImporting ||
                              !!results[transaction.id] ||
                              transferDrafts[transaction.id]?.sent
                            }
                            onClick={() => removeTransaction(transaction.id)}
                            aria-label={`Quitar movimiento ${index + 1}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
            )}

            <Link
              href="/transactions"
              target="_blank"
              className="inline-flex min-h-11 items-center underline"
            >
              Revisar Movimientos en otra pestaña
            </Link>
            {confirmation && (
              <section
                aria-label="Confirmación de importación"
                className="my-4 rounded-xl border p-4"
              >
                <h2 className="font-semibold">Confirmar filas listas</h2>
                <p>
                  Las pendientes, rechazadas o ya importadas permanecen en el lote. Las
                  coincidencias requieren revisión explícita.
                </p>
                {[
                  ...new Set(
                    importableTransactions
                      .filter((row) => !results[row.id])
                      .map((row) => row.currency),
                  ),
                ].map((currency) => {
                  const rows = importableTransactions.filter(
                    (row) => !results[row.id] && row.currency === currency,
                  )
                  return (
                    <p key={currency}>
                      {currency}: {rows.length} movimientos ·{" "}
                      {formatCurrency(sumMoney(rows.map((row) => row.amount)), currency)} netos
                    </p>
                  )
                })}
              </section>
            )}
            {/* Footer Actions */}
            {transactions.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t pt-4">
                <p className="text-sm text-muted-foreground">
                  Se importarán los movimientos sin errores que tengan cuenta, sobre, fecha e
                  importe válidos ({importableCount} listos)
                </p>
                <Button
                  onClick={handleImport}
                  disabled={
                    importableCount === 0 ||
                    isImporting ||
                    importableTransactions.every((row) => !!results[row.id])
                  }
                >
                  {isImporting
                    ? "Importando…"
                    : confirmation
                      ? "Confirmar importación"
                      : `Revisar importación (${importableCount})`}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
