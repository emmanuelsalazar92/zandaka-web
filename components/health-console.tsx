"use client"

import { ArrowLeft, CircleAlert, CircleCheck, CircleHelp, CircleX, RefreshCw } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatAccountingTimestamp, formatIsoDateOnly } from "@/lib/date-only"
import {
  checkExpires,
  checkIds,
  checkMessage,
  diagnosticLifetimeMs,
  diagnosticTimeoutMs,
  fetchDiagnostics,
  findCheck,
  type DiagnosticCheck,
  type DiagnosticReport,
  type HealthState,
  type Outcome,
} from "@/lib/diagnostic-health"
import { cn } from "@/lib/utils"

const services = {
  api: "API",
  sqlite: "SQLite",
  exchangeRate: "Tipo de cambio",
  reportArchive: "Archivo de reportes",
} as const

const statuses = {
  ok: { label: "Operativo", icon: CircleCheck, color: "text-success bg-success/10" },
  degraded: { label: "Degradado", icon: CircleAlert, color: "text-warning bg-warning/10" },
  failed: { label: "Fallo", icon: CircleX, color: "text-error bg-error/10" },
  unknown: { label: "Por verificar", icon: CircleHelp, color: "text-muted-foreground bg-muted" },
}

const outcomeMessages = {
  timeout: "La API no respondió en 4 segundos.",
  transport: "No se pudo contactar la API.",
  restricted: "El diagnóstico requiere acceso de operador.",
  disabled: "El diagnóstico no está habilitado en este entorno.",
  invalid: "La respuesta del diagnóstico no se pudo verificar.",
}

// PasswordCredential is optional in Chromium and absent in some DOM typings.
const operatorId = "zandaka-operator"
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
function passwordManager() {
  if (
    !window.isSecureContext ||
    window.top !== window ||
    location.hostname !== "127.0.0.1" ||
    !navigator.credentials
  )
    return undefined
  return (
    window as Window & {
      PasswordCredential?: new (data: { id: string; password: string }) => Credential
    }
  ).PasswordCredential
}

type Reading = {
  attempt: number
  outcome: Outcome
  receivedAt: number
  openedAt: string
  lastReport?: DiagnosticReport
  secureContext: boolean
  usedAccess: boolean
}

type Row = {
  label: string
  state: HealthState
  message: string
  checkedAt?: string
  dataDate?: string
  previous?: DiagnosticCheck
}

function DateTime({ value }: { value: string }) {
  return <time dateTime={value}>{formatAccountingTimestamp(value)}</time>
}

function HealthRow({ row }: { row: Row }) {
  const { icon: Icon, label, color } = statuses[row.state]
  return (
    <li className="grid gap-2 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-4">
      <div className="min-w-0 space-y-1.5">
        <h3 className="font-semibold">{row.label}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{row.message}</p>
      </div>
      <div className="min-w-0 space-y-1.5 text-sm sm:text-right">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
            color,
          )}
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          {label}
        </span>
        {row.checkedAt && (
          <p className="text-muted-foreground">
            Comprobado <DateTime value={row.checkedAt} />
          </p>
        )}
        {row.dataDate && (
          <p className="text-muted-foreground">
            Cotización del <time dateTime={row.dataDate}>{formatIsoDateOnly(row.dataDate)}</time>
          </p>
        )}
        {row.previous && (
          <p className="text-muted-foreground">
            Última lectura · {statuses[row.previous.state].label} ·{" "}
            <DateTime value={row.previous.checkedAt} />
          </p>
        )}
      </div>
    </li>
  )
}

export function HealthConsole() {
  const operatorToken = useRef<string>(undefined)
  const remember = useRef(false)
  const [managerMessage, setManagerMessage] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [reading, setReading] = useState<Reading>()
  const [clock, setClock] = useState(0)
  const busy = reading?.attempt !== attempt

  useEffect(() => {
    const controller = new AbortController()
    const openedAt = new Date().toISOString()
    const token = window.isSecureContext ? operatorToken.current : undefined
    function complete(outcome: Outcome) {
      const receivedAt = Date.now()
      const Password = passwordManager()
      if (remember.current && token && Password && outcome.kind === "report") {
        void navigator.credentials
          .store(new Password({ id: operatorId, password: token }))
          .catch(() => setManagerMessage("No se pudo guardar el acceso en este navegador."))
      }
      remember.current = false
      if (outcome.kind === "restricted" || outcome.kind === "disabled")
        operatorToken.current = undefined
      setReading((previous) => ({
        attempt,
        outcome,
        receivedAt,
        openedAt: previous?.openedAt ?? openedAt,
        secureContext: window.isSecureContext,
        usedAccess: token !== undefined,
        lastReport:
          outcome.kind === "report"
            ? outcome.report
            : outcome.kind === "restricted" || outcome.kind === "disabled"
              ? undefined
              : previous?.lastReport,
      }))
    }
    const timer = window.setTimeout(() => {
      controller.abort()
      complete({ kind: "timeout" })
    }, diagnosticTimeoutMs)
    fetchDiagnostics(controller.signal, token).then(
      (outcome) => {
        if (controller.signal.aborted) return
        window.clearTimeout(timer)
        complete(outcome)
      },
      () => {
        if (controller.signal.aborted) return
        window.clearTimeout(timer)
        complete({ kind: "transport" })
      },
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [attempt])

  useEffect(() => {
    if (!reading) return
    const { receivedAt, outcome } = reading
    const expiry =
      outcome.kind === "report"
        ? outcome.report.checks.map((check) => checkExpires(outcome.report, check, receivedAt))
        : [receivedAt + diagnosticLifetimeMs]
    const next = Math.min(...expiry.filter((date) => date > Math.max(clock, receivedAt)))
    const syncClock = () => setClock(Date.now())
    const timer = Number.isFinite(next)
      ? window.setTimeout(syncClock, Math.max(0, next - Date.now()))
      : undefined
    document.addEventListener("visibilitychange", syncClock)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", syncClock)
    }
  }, [reading, clock])

  const now = Math.max(clock, reading?.receivedAt ?? 0)
  const outcome = busy ? undefined : reading?.outcome
  const unavailable = outcome && outcome.kind !== "report" ? outcome.kind : undefined
  const expiredAttempt = !!(reading && now >= reading.receivedAt + diagnosticLifetimeMs)
  const rows: Row[] = [
    {
      label: "Web",
      state: "ok",
      message: "Esta pantalla cargó en tu sesión.",
      checkedAt: reading?.openedAt,
    },
    ...checkIds.map((id): Row => {
      const label = services[id]
      const previous = reading?.lastReport ? findCheck(reading.lastReport, id) : undefined
      if (outcome?.kind === "report" && reading) {
        const check = findCheck(outcome.report, id)
        if (check && now < checkExpires(outcome.report, check, reading.receivedAt))
          return {
            label,
            state: check.state,
            message: checkMessage(check),
            checkedAt: check.checkedAt,
            dataDate: check.dataDate,
          }
        return { label, state: "unknown", message: "La lectura venció.", previous }
      }
      if (busy) return { label, state: "unknown", message: "Comprobación en curso.", previous }
      if (expiredAttempt)
        return { label, state: "unknown", message: "Hace falta una lectura actual.", previous }
      if (id === "api" && unavailable && reading)
        return {
          label,
          state: unavailable === "transport" || unavailable === "timeout" ? "failed" : "unknown",
          message: outcomeMessages[unavailable],
          checkedAt: new Date(reading.receivedAt).toISOString(),
          previous,
        }
      return { label, state: "unknown", message: "Sin lectura en esta comprobación.", previous }
    }),
  ]
  const summary = busy
    ? "Comprobando servicios…"
    : unavailable === "restricted"
      ? "Acceso restringido"
      : unavailable === "disabled"
        ? "Diagnóstico desactivado"
        : rows.some((row) => row.state === "failed" || row.state === "degraded")
          ? "Hay servicios que revisar"
          : rows.some((row) => row.state === "unknown")
            ? "Hay servicios por verificar"
            : "Servicios operativos"

  return (
    <div className="marea-surface min-w-0 space-y-6 rounded-2xl bg-background p-3 wrap-anywhere sm:p-5">
      <PageHeader title="Salud de la aplicación">
        <Button variant="ghost" asChild>
          <Link href="/settings">
            <ArrowLeft aria-hidden="true" />
            Ajustes
          </Link>
        </Button>
        <Button
          aria-disabled={busy}
          className="aria-disabled:cursor-wait aria-disabled:opacity-60"
          onClick={() => {
            if (!busy) setAttempt((value) => value + 1)
          }}
        >
          <RefreshCw aria-hidden="true" />
          Actualizar
        </Button>
      </PageHeader>
      <section
        className="atlantic-hero space-y-2 rounded-2xl p-5 sm:p-7"
        aria-label="Estado general"
      >
        <p
          role="status"
          aria-atomic="true"
          className="text-xl leading-tight font-semibold sm:text-2xl"
        >
          {summary}
        </p>
        {reading && (
          <p className="hero-caption text-sm">
            {busy ? "Lectura anterior" : "Última consulta"} ·{" "}
            <DateTime
              value={
                reading.outcome.kind === "report"
                  ? reading.outcome.report.checkedAt
                  : new Date(reading.receivedAt).toISOString()
              }
            />{" "}
            · Costa Rica
          </p>
        )}
      </section>
      {unavailable === "restricted" &&
        (reading?.secureContext ? (
          <form
            className="flex flex-wrap items-end gap-3"
            method="post"
            onSubmit={(event) => {
              event.preventDefault()
              if (!window.isSecureContext) return
              const form = event.currentTarget
              const token = new FormData(form).get("operator-token")
              if (typeof token !== "string" || !tokenPattern.test(token)) return
              setManagerMessage("")
              remember.current = new FormData(form).has("remember")
              operatorToken.current = token
              form.reset()
              setAttempt((value) => value + 1)
            }}
          >
            <div className="min-w-0 grow space-y-2 sm:max-w-xs">
              <Label htmlFor="operator-token">Token de operador</Label>
              <Input
                id="operator-token"
                name="operator-token"
                type="password"
                autoComplete="off"
                required
                minLength={43}
                maxLength={43}
                pattern="[A-Za-z0-9_\-]{43}"
              />
            </div>
            <Button type="submit">Consultar diagnóstico</Button>
            {passwordManager() && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async (event) => {
                    const button = event.currentTarget
                    setManagerMessage("")
                    try {
                      const options: CredentialRequestOptions & { password: boolean } = {
                        password: true,
                        mediation: "required",
                      }
                      const saved = await navigator.credentials.get(options)
                      if (!button.isConnected) return
                      if (
                        saved?.type === "password" &&
                        saved.id === operatorId &&
                        "password" in saved &&
                        typeof saved.password === "string" &&
                        tokenPattern.test(saved.password)
                      ) {
                        operatorToken.current = saved.password
                        setAttempt((value) => value + 1)
                        return
                      }
                    } catch {
                      // Cancellation and unsupported stores fall back to manual access.
                    }
                    setManagerMessage("No se seleccionó un acceso de Zandaka.")
                  }}
                >
                  Usar acceso guardado
                </Button>
                <label className="flex w-full items-center gap-2 text-sm">
                  <input type="checkbox" name="remember" />
                  Guardar en el gestor de contraseñas de este navegador
                </label>
              </>
            )}
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            Usa el túnel de operador en Windows o abre la consola por HTTPS.
          </p>
        ))}
      {managerMessage && (
        <p role="status" className="text-sm">
          {managerMessage}
        </p>
      )}
      {!busy &&
        reading?.usedAccess &&
        unavailable !== "restricted" &&
        unavailable !== "disabled" && (
          <Button
            variant="outline"
            onClick={() => {
              operatorToken.current = undefined
              setManagerMessage("")
              setReading(undefined)
              setAttempt((value) => value + 1)
            }}
          >
            Cerrar acceso de operador
          </Button>
        )}
      <section aria-labelledby="service-readings">
        <h2 id="service-readings" className="mb-1 text-lg font-semibold">
          Servicios
        </h2>
        <ul className="divide-y border-y" aria-label="Estado de los servicios">
          {rows.map((row) => (
            <HealthRow key={row.label} row={row} />
          ))}
        </ul>
      </section>
    </div>
  )
}
