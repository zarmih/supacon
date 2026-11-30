import { esc } from './html'
import type { ViewModel } from './model'
import { eveningScreen, focusScreen, journalScreen, missScreen, morningScreen, sessionScreen } from './screens/journal'
import { insightsScreen } from './screens/insights'
import { onboardingScreen, planScreen, practiceScreen, protocolScreen, settingsScreen, snapshotTime, triggersScreen } from './screens/more'
import { pauseScreen } from './screens/pause'
import { quickScreen } from './screens/quick'
import { experimentScreen, weekReviewScreen } from './screens/week'
import { reportScreen } from './screens/report'
import { todayScreen } from './screens/today'

export function renderStorageUnavailable(dict: ViewModel['dict']): string {
  return `<main class="app is-bare">
    <div class="storage-banner banner" role="alert">
      <div class="storage-banner-content">
        <h1>${esc(dict.errors.storageUnavailableTitle)}</h1>
        <p>${esc(dict.errors.storageUnavailable)}</p>
      </div>
      <button type="button" class="btn primary slim">${esc(dict.errors.retryLoad)}</button>
    </div>
  </main>`
}

export function render(view: ViewModel): string {
  const bare = view.route.name === 'pause' || view.route.name === 'session' || view.route.name === 'onboarding' || view.route.name === 'focus'
  const body = screen(view)
  return `<div class="app${bare ? ' is-bare' : ''}">
    ${view.offline ? `<div class="offline-banner" role="status"><span class="offline-dot" aria-hidden="true"></span>${esc(view.dict.offlineNotice)}</div>` : ''}
    ${
      view.storageError
        ? `<div class="storage-banner banner" role="alert">
            <div class="storage-banner-content">
              <strong>${esc(view.dict.errors.storageTitle)}</strong>
              <p>${esc(view.dict.errors.storage)}</p>
            </div>
            <div class="pair">
              <button type="button" class="btn primary slim" data-action="retry-save">${esc(view.dict.errors.retrySave)}</button>
              <button type="button" class="btn ghost slim" data-action="export">${esc(view.dict.settingsScreen.export)}</button>
            </div>
          </div>`
        : ''
    }
    ${
      view.updateReady
        ? `<div class="update-banner banner" role="status" data-banner="update">
            <p>${esc(view.dict.update.ready)}</p>
            <div class="pair">
              <button type="button" class="btn primary slim" data-action="update-apply">${esc(view.dict.update.apply)}</button>
              <button type="button" class="btn ghost slim" data-action="update-later">${esc(view.dict.update.later)}</button>
            </div>
          </div>`
        : ''
    }
    ${bare ? '' : top(view)}
    <main class="screen">${body}</main>
    ${bare ? '' : tabs(view)}
    ${view.toast ? `<p class="toast" role="status">${esc(view.toast)}</p>` : ''}
    ${view.confirm ? confirm(view) : ''}
  </div>`
}

function screen(view: ViewModel): string {
  switch (view.route.name) {
    case 'onboarding':
      return onboardingScreen(view)
    case 'pause':
      return pauseScreen(view)
    case 'session':
      return sessionScreen(view)
    case 'morning':
      return morningScreen(view)
    case 'evening':
      return eveningScreen(view)
    case 'focus':
      return focusScreen(view)
    case 'insights':
      return insightsScreen(view)
    case 'triggers':
      return triggersScreen(view)
    case 'protocol':
      return protocolScreen(view)
    case 'settings':
      return settingsScreen(view)
    case 'practice':
      return practiceScreen(view)
    case 'plan':
      return planScreen(view)
    case 'quick':
      return quickScreen(view)
    case 'experiment':
      return experimentScreen(view)
    case 'week':
      return weekReviewScreen(view)
    case 'miss':
      return missScreen(view)
    case 'journal':
    case 'history':
      return journalScreen(view)
    case 'report':
      return reportScreen(view)
    default:
      return todayScreen(view)
  }
}

function top(view: ViewModel): string {
  const { dict } = view
  return `<header class="top">
    <a class="word" href="#/today">${esc(dict.appName)}</a>
    <a href="#/protocol">${esc(dict.nav.protocol)}</a>
    <a href="#/settings">${esc(dict.nav.settings)}</a>
  </header>`
}

function tabs(view: ViewModel): string {
  const { dict, route } = view
  return `<nav class="tabbar" aria-label="${esc(dict.a11y.menu)}">
    <a href="#/today" ${route.name === 'today' ? 'aria-current="page"' : ''}>${esc(dict.nav.today)}</a>
    <a href="#/insights" ${route.name === 'insights' ? 'aria-current="page"' : ''}>${esc(dict.nav.insights)}</a>
  </nav>`
}

function confirm(view: ViewModel): string {
  const { dict, confirm: kind } = view
  if (!kind) return ''
  const copy =
    kind === 'erase'
      ? { title: dict.confirm.eraseTitle, body: dict.confirm.eraseBody, yes: dict.confirm.eraseYes }
      : kind === 'restart'
        ? { title: dict.confirm.restartTitle, body: dict.confirm.restartBody, yes: dict.confirm.restartYes }
        : kind === 'import'
          ? {
              title: dict.confirm.importTitle,
              body: view.importPreview
                ? dict.confirm.importBody(view.importPreview.pauseCount, view.importPreview.dateRange)
                : dict.confirm.importBodyGeneric,
              yes: dict.confirm.importYes,
            }
          : kind === 'snapshot' && view.snapshotPending
            ? {
                title: dict.snapshots.confirmTitle,
                body: dict.snapshots.confirmBody(snapshotTime(view.snapshotPending.createdAt), dict.snapshots.entries(view.snapshotPending.records)),
                yes: dict.snapshots.confirmYes,
              }
            : { title: dict.confirm.exampleTitle, body: dict.confirm.exampleBody, yes: dict.confirm.exampleYes }
  return `<div class="dialog-back" data-action="confirm-cancel">
    <div class="dialog card" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-body" tabindex="-1" data-action="stop">
      <h2 id="dialog-title">${esc(copy.title)}</h2>
      <p id="dialog-body">${esc(copy.body)}</p>
      <button type="button" class="btn primary" data-action="confirm-yes">${esc(copy.yes)}</button>
      <button type="button" class="btn ghost" data-action="confirm-cancel">${esc(dict.cancel)}</button>
    </div>
  </div>`
}

