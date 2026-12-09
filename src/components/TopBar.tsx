import React from 'react';
import {
  Download,
  FolderOpen,
  ImagePlus,
  Keyboard,
  Magnet,
  Moon,
  Redo2,
  RefreshCw,
  Save,
  Sun,
  Undo2,
} from 'lucide-react';
import type { ThemeMode } from '../types/tessera';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onImportPhotos: () => void;
  onOpenProject: () => void;
  onSaveProject: () => void;
  onOpenShortcuts: () => void;
  onOpenExport: () => void;
  snapEnabled?: boolean;
  onToggleSnap?: () => void;
  appVersion?: string;
  updateAvailable?: boolean;
  onCheckForUpdates?: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onToggleMobileSidebar?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  onProjectNameChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onImportPhotos,
  onOpenProject,
  onSaveProject,
  onOpenShortcuts,
  onOpenExport,
  snapEnabled = true,
  onToggleSnap,
  appVersion = '1.0.0',
  updateAvailable = false,
  onCheckForUpdates,
  theme,
  onToggleTheme,
  onToggleMobileSidebar,
}) => {
  return (
    <header className="h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 lg:px-5 flex items-center justify-between gap-4 z-30">
      {/* Zone 1: Brand + Project Name */}
      <div className="flex items-center gap-3 min-w-0">
        {onToggleMobileSidebar && (
          <button
            type="button"
            onClick={onToggleMobileSidebar}
            aria-label="Toggle tools sidebar"
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
        )}

        <div className="flex items-center gap-2.5 shrink-0">
          <img
            src="./icon.svg"
            alt="FolioGrid logo"
            className="w-7 h-7 rounded-md shrink-0 shadow-xs"
          />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            FolioGrid
          </span>
        </div>

        <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
          /
        </span>

        <input
          type="text"
          value={projectName}
          onChange={(e) => onProjectNameChange(e.target.value)}
          aria-label="Project Name"
          className="hidden sm:block w-40 md:w-48 px-2 py-1 text-sm font-medium bg-transparent rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-500 focus:outline-none text-slate-700 dark:text-slate-200 truncate"
        />
      </div>

      {/* Zone 2: Studio File & History Actions */}
      <nav aria-label="Project Actions" className="hidden md:flex items-center gap-1.5">
        <button
          type="button"
          onClick={onImportPhotos}
          title="Import Photos (Ctrl+O)"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <ImagePlus className="w-3.5 h-3.5" />
          <span>Import</span>
        </button>

        <button
          type="button"
          onClick={onOpenProject}
          title="Open .foliogrid Project"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>Open</span>
        </button>

        <button
          type="button"
          onClick={onSaveProject}
          title="Save Project (Ctrl+S)"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save</span>
        </button>

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <Undo2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Shortcuts & Defaults"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Keyboard className="w-3.5 h-3.5" />
          <span>Shortcuts &amp; Defaults</span>
        </button>
      </nav>

      {/* Zone 3: Snap Guides Toggle, Theme Switch, PWA Install & Primary Export CTA */}
      <div className="flex items-center gap-2 shrink-0">
        {onToggleSnap && (
          <button
            type="button"
            onClick={onToggleSnap}
            aria-pressed={snapEnabled}
            aria-label="Toggle Snap Guides"
            title={snapEnabled ? 'Smart Snap Guides: ON' : 'Smart Snap Guides: OFF'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              snapEnabled
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Snap</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
          <span className="hidden xl:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>

        {onCheckForUpdates && (
          <button
            type="button"
            onClick={onCheckForUpdates}
            aria-label="Check for Updates"
            title={`Check for Updates (v${appVersion})`}
            className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              updateAvailable
                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Check for Updates</span>
            <span className="font-mono-tabular text-[11px] opacity-80">v{appVersion}</span>
            {updateAvailable && (
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
              />
            )}
          </button>
        )}

        <PWAInstallButton />

        <button
          type="button"
          onClick={onOpenExport}
          title="Export Collage (Ctrl+E)"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
};
