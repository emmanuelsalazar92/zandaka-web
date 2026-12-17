"use client"

import { ChevronDown } from "lucide-react"
import * as React from "react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const MONTH_NAMES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
]

type BudgetMonthPickerProps = {
  value: string
  onChange: (value: string) => void
  emptyLabel?: string
  allowClear?: boolean
  triggerId?: string
  triggerClassName?: string
}

export function BudgetMonthPicker({
  value,
  onChange,
  emptyLabel = "Elige el mes",
  allowClear = false,
  triggerId,
  triggerClassName,
}: BudgetMonthPickerProps) {
  const currentDate = new Date()
  const currentYear = currentDate.getFullYear()
  const [valueYear = "", valueMonth = ""] = value.split("-")
  const [draft, setDraft] = React.useState({ value, year: valueYear, month: valueMonth })
  if (draft.value !== value) setDraft({ value, year: valueYear, month: valueMonth })
  const { year, month } = draft.value === value ? draft : { year: valueYear, month: valueMonth }

  const years = React.useMemo(
    () => Array.from({ length: 11 }, (_, index) => `${currentYear + 5 - index}`),
    [currentYear],
  )

  const label =
    year && month ? `${MONTH_NAMES[Number.parseInt(month, 10) - 1]} ${year}` : emptyLabel

  const applySelection = (nextYear: string, nextMonth: string) => {
    if (nextYear && nextMonth) {
      onChange(`${nextYear}-${nextMonth}`)
      return
    }

    if (allowClear) {
      onChange("")
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          id={triggerId}
          variant="outline"
          className={triggerClassName ?? "w-full justify-between font-normal"}
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[280px] p-3" align="start">
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-medium">Año</p>
            <Select
              value={year || undefined}
              onValueChange={(nextYear) => {
                setDraft({ value, year: nextYear, month })
                applySelection(nextYear, month)
              }}
            >
              <SelectTrigger aria-label="Año del presupuesto">
                <SelectValue placeholder="Elige el año" />
              </SelectTrigger>
              <SelectContent>
                {years.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium">Mes</p>
            <Select
              value={month || undefined}
              onValueChange={(nextMonth) => {
                setDraft({ value, year, month: nextMonth })
                applySelection(year, nextMonth)
              }}
            >
              <SelectTrigger aria-label="Mes del presupuesto">
                <SelectValue placeholder="Elige el mes" />
              </SelectTrigger>
              <SelectContent>
                {MONTH_NAMES.map((name, index) => {
                  const optionValue = `${index + 1}`.padStart(2, "0")
                  return (
                    <SelectItem key={optionValue} value={optionValue}>
                      {name}
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>
          {allowClear ? (
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => {
                setDraft({ value, year: "", month: "" })
                onChange("")
              }}
            >
              Quitar filtro de mes
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
