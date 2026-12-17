/**
 * Shared UI components. Portuguese-BR labels live near the UI (§2.1).
 * Baseline library ships when GRE-57 (P00) closes — not in backend issues (D-0036).
 */

export const UI_PACKAGE = "@lazuli/ui" as const;

export { BookLoader } from "./components/book-loader";
export type { BookLoaderProps } from "./components/book-loader";
export { TypewriterLoader } from "./components/typewriter-loader";
export type { TypewriterLoaderProps } from "./components/typewriter-loader";

export { Avatar, avatarVariants } from "./components/avatar";
export type { AvatarProps, AvatarSize } from "./components/avatar";
export { Badge, badgeVariants } from "./components/badge";
export type { BadgeProps, BadgeVariant } from "./components/badge";
export {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  alertVariants,
} from "./components/alert";
export type {
  AlertActionProps,
  AlertContentProps,
  AlertDescriptionProps,
  AlertIconProps,
  AlertProps,
  AlertTitleProps,
  AlertVariant,
} from "./components/alert";
export { Button, buttonVariants } from "./components/button";
export type { ButtonProps, ButtonSize, ButtonVariant } from "./components/button";
export { DataTablePage } from "./components/data-table-page";
export { DataTable } from "./components/data-table";
export type { DataTableColumn, DataTableProps, DataTableState } from "./components/data-table";
export type { TablePaginationConfig } from "./components/table-pagination";
export { TableFilters, TableFilterChips } from "./components/table-filters";
export { allMatchLabel } from "./components/table-filter-model";
export type {
  RemoteOptionsResult,
  TableFilterField,
  TableFilterMatch,
  TableFilterOption,
} from "./components/table-filters";
export type { DataTablePageProps } from "./components/data-table-page";
export { EmptyState } from "./components/empty-state";
export type { EmptyStateProps } from "./components/empty-state";
export { Input } from "./components/input";
export type { InputProps, InputSize } from "./components/input";
export { fileProblem, FileUpload, formatFileSize } from "./components/file-upload";
export type { FileLimits, FileProblem, FileUploadProps } from "./components/file-upload";
export { FileAttachmentDialog } from "./components/file-attachment-dialog";
export type { FileAttachmentDialogProps } from "./components/file-attachment-dialog";
export { CurrencyInput } from "./components/currency-input";
export type { CurrencyInputProps } from "./components/currency-input";
export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./components/select";
export type {
  SelectContentProps,
  SelectGroupProps,
  SelectItemProps,
  SelectLabelProps,
  SelectProps,
  SelectScrollDownButtonProps,
  SelectScrollUpButtonProps,
  SelectSeparatorProps,
  SelectSize,
  SelectTriggerProps,
  SelectValueProps,
} from "./components/select";
export { cn } from "./lib/utils";
export { Checkbox, checkboxVariants } from "./components/checkbox";
export type { CheckboxProps, CheckboxSize } from "./components/checkbox";
export { Switch } from "./components/switch";
export type { SwitchProps } from "./components/switch";
export { Textarea } from "./components/textarea";
export type { TextareaProps } from "./components/textarea";
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/tooltip";
export type { TooltipContentProps, TooltipProps, TooltipTriggerProps } from "./components/tooltip";
export {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  dialogContentVariants,
} from "./components/dialog";
export type {
  DialogBackdropProps,
  DialogBodyProps,
  DialogCloseProps,
  DialogCloseButtonProps,
  DialogContentProps,
  DialogDescriptionProps,
  DialogFooterProps,
  DialogHeaderProps,
  DialogPortalProps,
  DialogProps,
  DialogTitleProps,
  DialogTriggerProps,
} from "./components/dialog";
export { Pagination } from "./components/pagination";
export type { PaginationProps } from "./components/pagination";
export { Stepper } from "./components/stepper";
export type { StepperItem, StepperProps, StepperStepState } from "./components/stepper";
export {
  Sheet,
  SheetBackdrop,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
  sheetContentVariants,
} from "./components/sheet";
export type {
  SheetBackdropProps,
  SheetBodyProps,
  SheetCloseProps,
  SheetContentProps,
  SheetDescriptionProps,
  SheetFooterProps,
  SheetHeaderProps,
  SheetPortalProps,
  SheetProps,
  SheetSize,
  SheetTitleProps,
  SheetTriggerProps,
} from "./components/sheet";
export {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
  popoverContentVariants,
} from "./components/popover";
export type {
  PopoverCloseProps,
  PopoverContentProps,
  PopoverDescriptionProps,
  PopoverProps,
  PopoverSize,
  PopoverTitleProps,
  PopoverTriggerProps,
} from "./components/popover";
export {
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  tabsListVariants,
  tabsTabVariants,
} from "./components/tabs";
export type {
  TabsListProps,
  TabsPanelProps,
  TabsProps,
  TabsSize,
  TabsTabProps,
  TabsVariant,
} from "./components/tabs";
export {
  Table,
  TableBody,
  TableCaption,
  TableContainer,
  TableActionRow,
  TableFooter,
  TableHeader,
  TableRow,
  tableCellSpacing,
  useTableDensity,
} from "./components/table";
export type {
  TableBodyProps,
  TableCaptionProps,
  TableContainerProps,
  TableDensity,
  TableFooterProps,
  TableHeaderProps,
  TableProps,
  TableRowProps,
} from "./components/table";
export { TableCell, TableEmpty, TableHead, tableHeadClassName } from "./components/table-cells";
export { TablePagination } from "./components/table-pagination";
export { FloatingToolbar } from "./components/floating-toolbar";
export { TableSkeleton } from "./components/table-skeleton";
export type { TableSkeletonProps } from "./components/table-skeleton";
export { Hint, markHintSeen, useHintSeen } from "./components/hint";
export type { HintProps } from "./components/hint";
export { InlineSkeleton } from "./components/inline-skeleton";
export type { InlineSkeletonProps } from "./components/inline-skeleton";
export type {
  TableCellProps,
  TableEmptyProps,
  TableHeadProps,
  TableSortDirection,
} from "./components/table-cells";
export type { TablePaginationProps } from "./components/table-pagination";
export { Label } from "./components/label";
export type { LabelProps } from "./components/label";
export { Field, FieldDescription, FieldError } from "./components/field";
export type { FieldDescriptionProps, FieldErrorProps, FieldProps } from "./components/field";

export { SegmentedControl, SegmentedControlItem } from "./components/segmented-control";
export type {
  SegmentedControlItemProps,
  SegmentedControlProps,
} from "./components/segmented-control";
export { FormRow, FormSection } from "./components/form-layout";
export type { FormRowColumns, FormRowProps, FormSectionProps } from "./components/form-layout";
export { SelectionValue } from "./components/search-select-value";
export { SearchSelect } from "./components/search-select";
export type { SearchSelectOption, SearchSelectProps } from "./components/search-select";

export { DetailHeader, DetailFacts, DetailFact } from "./components/detail-header";

export { PencilLoader } from "./components/pencil-loader";
export type { PencilLoaderProps } from "./components/pencil-loader";

export { useArrival } from "./hooks/use-arrival";
export { useStickyBoundary } from "./hooks/use-sticky-boundary";

export { CommandMenu } from "./components/command-menu";
export type { CommandMenuItem, CommandMenuProps } from "./components/command-menu";

export {
  ScheduleCalendar,
  getScheduleCalendarRange,
  getScheduleCalendarNavigation,
} from "./components/schedule-calendar";
export type {
  ScheduleCalendarProps,
  CalendarDateRange,
  CalendarDateWindow,
  CalendarView,
  CalendarEvent,
  CalendarInterval,
  CalendarBlockedInterval,
  CalendarBackgroundInterval,
  CalendarRangeSelection,
  CalendarEventRenderContext,
} from "./components/schedule-calendar";
export { ScheduleCalendarDatePicker } from "./components/schedule-calendar-date-picker";

export { Timeline, TimelineSkeleton } from "./components/timeline";
export type {
  TimelineProps,
  TimelineItem,
  TimelineGroup,
  TimelineLayout,
  TimelineSkeletonProps,
} from "./components/timeline";

export { ToastProvider, toastManager } from "./components/toast";
export { ToastAlert, type ToastAlertProps } from "./components/toast-alert";

export {
  AttachmentPanel,
  AttachmentRow,
  AttachmentAdd,
  AttachmentUploadRow,
} from "./components/attachment-panel";

export {
  UsageMeter,
  usageMeterState,
  USAGE_METER_NEAR_FRACTION,
  type UsageMeterProps,
  type UsageMeterState,
} from "./components/usage-meter";
export {
  UsageRing,
  UsageRingMark,
  UsageRingPair,
  usageRingState,
  type UsageRingPairProps,
  type UsageRingProps,
  type UsageRingTone,
} from "./components/usage-ring";

export { AvatarFigure, AvatarPhoto, AvatarVacant } from "./components/avatar-figure";
export type { AvatarFigureProps, AvatarMark, AvatarVacantProps } from "./components/avatar-figure";
export { BalanceStrip } from "./components/balance-strip";
export type { BalanceChange, BalanceRow, BalanceTerm } from "./components/balance-strip";
export { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./components/collapsible";
export type { CollapsibleContentProps } from "./components/collapsible";
export { IconAction } from "./components/icon-action";
export type { IconActionProps } from "./components/icon-action";
export { PagePath, RecordPager } from "./components/page-path";
export type { PagePathItem, PagePathProps, RecordPagerProps } from "./components/page-path";

export { AttachButton, AttachmentEditor, AttachmentList } from "./components/attachments";
export { DOCUMENT_LIMITS } from "./components/attachments/model";
export type {
  AttachmentFile,
  AttachmentLimits,
  AttachmentState,
} from "./components/attachments/model";
export { AttachmentThumb } from "./components/attachments/thumb";
export { useAttachments } from "./components/attachments/use-attachments";
export type { Attachments, AttachmentUpload } from "./components/attachments/use-attachments";
export { Notes } from "./components/notes";
export type { NotesProps } from "./components/notes";
export { NoteBody } from "./components/notes/body";
export { NoteCount, NoteGlimpse } from "./components/notes/hint";
export type { Note, NoteDraft, NoteSubject, NoteVersion } from "./components/notes/model";
