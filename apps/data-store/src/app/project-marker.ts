import { projectMarker } from '@devx-micro/project-marker';

/**
 * The project `data-store` serves: the generic `@devx-micro/project-marker` bound to `.mvp`.
 *
 * 🔴 **The app owns the marker, the stores do not.** Both stores take an explicit `storagePath`, so
 * neither library knows which tool's project it is in. This app finds the project, then hands each
 * store its own directory beneath the marker: `<root>/.mvp/document-store` and
 * `<root>/.mvp/graph-store` (ADR-017 D3).
 *
 * The directory is `.mvp` because the projects this app serves are made by `mvp init`.
 */
export const marker = projectMarker({
  directory: '.mvp',
  hint: 'Run `mvp init` in the project root to create one.',
});

export { WorkspaceError, type Workspace } from '@devx-micro/project-marker';
