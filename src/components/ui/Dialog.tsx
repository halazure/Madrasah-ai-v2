import * as React from "react"
import { useEffect, useRef } from "react"
import { cn } from "../../utils/cn"
import { X } from "lucide-react"

interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
  maxWidthClass?: string
}

// L-1: tumpukan dialog yang sedang terbuka. Escape hanya menutup dialog
// paling atas, sehingga dialog yang tertumpuk (mis. QuickAdd di atas
// Command Palette) tertutup satu per satu, bukan sekaligus.
const openDialogStack: Array<() => void> = []

export function Dialog({ open, onOpenChange, children, maxWidthClass = "max-w-lg" }: DialogProps) {
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  useEffect(() => {
    if (!open) return
    const close = () => onOpenChangeRef.current(false)
    openDialogStack.push(close)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openDialogStack[openDialogStack.length - 1] === close) {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener("keydown", handleKeyDown, true)
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true)
      const idx = openDialogStack.indexOf(close)
      if (idx !== -1) openDialogStack.splice(idx, 1)
    }
  }, [open ])

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-0">
      <div 
        className="fixed inset-0 bg-black/45 backdrop-blur-[4px] transition-opacity duration-300"
        onClick={() => onOpenChange(false)}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={cn(`relative z-[100] w-full bg-white rounded-2xl shadow-2xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[90dvh] overflow-hidden`, maxWidthClass)}
      >
        <button
          onClick={() => onOpenChange(false)}
          className="absolute right-2.5 top-2.5 sm:right-4 sm:top-4 rounded-xl min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center text-gray-400 hover:text-gray-900 hover:bg-gray-50 transition-colors cursor-pointer z-[100]"
          aria-label="Tutup"
        >
          <X className="w-4 h-4" />
        </button>
        {children}
      </div>
    </div>
  )
}

export function DialogHeader({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("flex flex-col space-y-1.5 p-5 sm:p-6 pb-4 border-b border-gray-100 shrink-0 pr-12", className)} {...props}>
      {children}
    </div>
  )
}

export function DialogTitle({ className, children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2 className={cn("text-lg sm:text-xl font-bold font-display leading-none tracking-tight text-gray-900", className)} {...props}>
      {children}
    </h2>
  )
}

export function DialogContent({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 text-sm text-gray-600 leading-relaxed", className)} {...props}>
      {children}
    </div>
  )
}

export function DialogFooter({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 p-4 sm:px-6 sm:py-4 border-t border-gray-100 bg-gray-50/50 rounded-b-2xl shrink-0 gap-2 sm:gap-0", className)} {...props}>
      {children}
    </div>
  )
}
