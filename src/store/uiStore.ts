import { create } from 'zustand';

interface UIState {
  searchOpen: boolean;
  quickAddOpen: boolean;
  quickAddAutoVoice: boolean;
  shortcutGuideOpen: boolean;
  aboutOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  setQuickAddOpen: (open: boolean, autoVoice?: boolean) => void;
  setShortcutGuideOpen: (open: boolean) => void;
  setAboutOpen: (open: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  searchOpen: false,
  quickAddOpen: false,
  quickAddAutoVoice: false,
  shortcutGuideOpen: false,
  aboutOpen: false,
  setSearchOpen: (open) => set({ searchOpen: open }),
  setQuickAddOpen: (open, autoVoice = false) =>
    set({ quickAddOpen: open, quickAddAutoVoice: open ? autoVoice : false }),
  setShortcutGuideOpen: (open) => set({ shortcutGuideOpen: open }),
  setAboutOpen: (open) => set({ aboutOpen: open }),
}));
