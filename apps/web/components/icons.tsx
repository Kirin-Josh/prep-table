/**
 * Lucide icons (§8.5): 2 px stroke, currentColor, hidden from assistive tech.
 * Every icon-only button sets its own aria-label. Import from here so sizes stay consistent.
 */
import { Bell, Book, Calendar, Check, ChevronDown, ChevronLeft, CircleQuestionMark, Copy, Download, MessageCircle, Plus, Share2, Settings, SquareCheckBig, Trash2, User, X, type LucideIcon } from "lucide-react";

type P = { size?: number };

const make = (Icon: LucideIcon, defaultSize: number, strokeWidth = 2) =>
  function AppIcon({ size = defaultSize }: P) {
    return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" />;
  };

export const IconCalendar = make(Calendar, 22);
export const IconBook = make(Book, 22);
export const IconCheckSquare = make(SquareCheckBig, 22);
export const IconQuiz = make(CircleQuestionMark, 22);
export const IconUser = make(User, 22);
export const IconChevronDown = make(ChevronDown, 18);
export const IconCopy = make(Copy, 20);
export const IconTrash = make(Trash2, 18);
export const IconChat = make(MessageCircle, 22);
export const IconPlus = make(Plus, 24, 2.4);
export const IconBack = make(ChevronLeft, 20);
export const IconBell = make(Bell, 20);
export const IconCheck = make(Check, 14, 3);
export const IconGear = make(Settings, 20);
export const IconX = make(X, 18);
export const IconDownload = make(Download, 20);
export const IconShare = make(Share2, 20);
