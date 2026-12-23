import { th } from "react-day-picker/locale/th"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer"
import { COPY } from "@/home/copy"
import { formatPickerDay, formatPickerMonth, formatPickerWeekday } from "@/home/format"
import { dayAfter, fromPickerDate, thaiDay, toPickerDate } from "@/mail/day"

const PARTS = {
  months: "relative",
  month: "w-full",
  nav: "absolute inset-x-0 top-0 flex h-10 items-center justify-between",
  month_caption: "flex h-10 items-center justify-center",
  caption_label: "text-base font-medium",
  weekday: "flex-1 py-1 text-sm font-normal text-muted-foreground",
  week: "flex h-11 w-full",
  day: "flex-1 p-0 text-center",
  day_button: "aspect-auto h-11 min-w-0 rounded-lg text-base font-medium",
  today: "",
  disabled: "",
}

interface ReturnCalendarProps {
  onPick: (day: string) => void
}

function ReturnCalendar({ onPick }: ReturnCalendarProps) {
  const today = toPickerDate(thaiDay(Date.now()))
  const tomorrow = dayAfter(today)
  return (
    <Calendar
      locale={th}
      today={today}
      defaultMonth={tomorrow}
      startMonth={tomorrow}
      disabled={{ before: tomorrow }}
      showOutsideDays={false}
      fixedWeeks
      className="w-full bg-transparent p-0 [--cell-size:--spacing(11)]"
      classNames={PARTS}
      formatters={{ formatCaption: formatPickerMonth, formatWeekdayName: formatPickerWeekday }}
      labels={{ labelGrid: formatPickerMonth, labelDayButton: formatPickerDay }}
      onDayClick={(date) => onPick(fromPickerDate(date))}
    />
  )
}

interface SnoozeSheetProps extends ReturnCalendarProps {
  open: boolean
  senderName: string
  onClose: () => void
}

export function SnoozeSheet({ open, senderName, onPick, onClose }: SnoozeSheetProps) {
  return (
    <Drawer open={open} onOpenChange={(next) => !next && onClose()}>
      <DrawerContent handle={false} overlayClassName="bg-black/30 supports-backdrop-filter:backdrop-blur-none">
        <div className="overflow-y-auto p-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <DrawerTitle className="text-center text-lg font-semibold">{COPY.pickReturnDay}</DrawerTitle>
          <DrawerDescription className="text-center text-base">{senderName}</DrawerDescription>
          <ReturnCalendar onPick={onPick} />
          <DrawerClose asChild>
            <Button variant="outline" className="mt-3 h-11 w-full">
              {COPY.cancel}
            </Button>
          </DrawerClose>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
