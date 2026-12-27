import { writable } from '../lib/store';

export const recentProjectsMenu = writable(false);

export function openRecentProjectsMenu(): void {
  recentProjectsMenu.set(true);
}

export function closeRecentProjectsMenu(): void {
  recentProjectsMenu.set(false);
}

export function toggleRecentProjectsMenu(): void {
  recentProjectsMenu.set(!recentProjectsMenu.getState());
}
