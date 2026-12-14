import './navigation.css'
import { face } from './controller-layout.js'

// Use the actual layout, including wrapping and scrolled-out rows. The header
// and footer sit outside the sheet's scroll area and keep their own rows.
function rows(root) {
  const groups = []
  for (const el of root.querySelectorAll('button, input, [data-pad-scroll]')) {
    if (el.matches(':disabled, [aria-disabled="true"]') || el.closest('[inert], [aria-hidden="true"]'))
      continue
    if (el.hasAttribute('data-pad-scroll') && el.scrollHeight <= el.clientHeight) continue
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height || getComputedStyle(el).visibility === 'hidden') continue
    const section = el.closest('header, footer, #sheet')
    const y = rect.y + rect.height / 2
    let row = groups.at(-1)
    // A guest's next action after the invite is Garage. Put the overflowing
    // room sheet between them so the D-pad can page through the roster.
    if (el.matches('.room .invite') && row?.items[0] === section) {
      groups.splice(-1, 0, { y, section, items: [el] })
      continue
    }
    if (!row || row.section !== section || Math.abs(row.y - y) > 10) {
      row = { y, section, items: [] }
      groups.push(row)
    }
    row.items.push(el)
  }
  // Offer the layout before paging through the long bindings list.
  const picker = groups.findIndex((row) => row.items[0].closest('.help .layout-picker'))
  if (picker > 0 && groups[picker - 1].items[0].hasAttribute('data-pad-scroll'))
    groups.splice(picker - 1, 0, ...groups.splice(picker, 1))
  return groups.map((row) => row.items)
}

function move(rows, current, direction) {
  const row = rows.findIndex((items) => items.includes(current))
  if (row < 0) return
  const items = rows[row]
  const delta = direction === 'left' || direction === 'up' ? -1 : 1
  const column = items.indexOf(current)
  if (direction === 'left' || direction === 'right')
    return items[(column + delta + items.length) % items.length]
  if (current.hasAttribute('data-pad-scroll')) {
    const top = current.scrollTop
    current.scrollTop += delta * current.clientHeight * 0.7
    if (Math.abs(current.scrollTop - top) > 1) return
  }
  const next = rows[(row + delta + rows.length) % rows.length]
  if (items.length === 1 || next[0].closest('.layout-picker'))
    return next.find((el) => el.matches('.active, [aria-pressed="true"], [aria-selected="true"]')) || next[0]
  return next[Math.min(column, next.length - 1)]
}

// The visual guide and Controls have actions outside the scrolling sheet.
// Leave Tab at either boundary to the browser. Inside, keep the reading
// order even when WebKit's system settings skip buttons while tabbing.
export function guideKey(app, event, briefing) {
  const { key, target, repeat } = event
  if (key === 'Tab') {
    const stops = [...app.querySelectorAll('button:enabled:not([tabindex="-1"]), [data-pad-scroll]')]
    const current = stops.indexOf(document.activeElement)
    const next = stops[current + (event.shiftKey ? -1 : 1)]
    if (current < 0 || !next) return false
    next.focus()
  } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (target.closest?.('.hint-picker')) {
      const row = [...target.parentElement.children]
      const delta = key === 'ArrowLeft' ? -1 : 1
      row[(row.indexOf(target) + delta + row.length) % row.length].focus()
    } else if (briefing) {
      const step = key === 'ArrowLeft' ? 'prev' : 'next'
      if (!repeat) app.querySelector(`[data-a="briefing-${step}"]`)?.click()
    } else if (target.role === 'tab') {
      if (!repeat) app.querySelector('[role="tab"]:not(:focus)').click()
    } else return false
  } else if (key === 'ArrowUp' || key === 'ArrowDown') {
    if (briefing) {
      const buttons = [...app.querySelectorAll('button')]
      const current = buttons.indexOf(document.activeElement)
      buttons[(current + (key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length].focus()
    } else if (key === 'ArrowDown' && target.role === 'tab') app.querySelector('#sheet').focus()
    else if (key === 'ArrowUp' && target.id === 'sheet' && !target.scrollTop)
      app.querySelector('[aria-selected="true"]')?.focus()
    else return false // Allow native scrolling in the bindings and notes.
  } else return false
  return true
}

// Editing a code never sends a join request. Confirm it in the regular
// multiplayer panel, including when the invite was already filled in.
function keypad(input) {
  const dialog = document.createElement('dialog')
  dialog.className = 'pad-code'
  dialog.setAttribute('aria-label', 'Enter room code')
  dialog.innerHTML = `<h1>Room code</h1><output aria-live="polite"></output>
    <div>${[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].map((key) => `<button data-letter="${key}">${key}</button>`).join('')}</div>
    <div><button data-pad-back>Cancel</button><button data-delete>Delete</button><button data-done>Done</button></div>`
  const done = dialog.querySelector('[data-done]')
  let code = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
  function render() {
    dialog.querySelector('output').textContent = code.padEnd(input.maxLength, '–')
    done.disabled = code.length !== input.maxLength
  }
  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('button')
    if (!button) return
    if (button.hasAttribute('data-pad-back') || button === done) {
      if (button === done) input.value = code
      dialog.close()
      if (button === done) input.nextElementSibling.focus()
      return
    }
    if (button.hasAttribute('data-delete')) code = code.slice(0, -1)
    else if (code.length < input.maxLength) code += button.dataset.letter
    render()
    if (!done.disabled) done.focus()
  })
  dialog.addEventListener('close', () => dialog.remove())
  render()
  input.closest('#app').append(dialog)
  dialog.showModal()
}

export function navigation(app, onDeviceChange, layout) {
  let enabled = false,
    otherInput = false,
    last,
    panel
  const guide = document.createElement('div')
  guide.className = 'pad-guide'
  guide.hidden = true
  guide.innerHTML = `<span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 1h6v6h6v6h-6v6H7v-6H1V7h6z"/></svg> Move</span>
    <span><i role="img"></i><b>Select</b></span><span><i role="img"></i><span data-back-label>Back</span></span>`
  document.body.append(guide)

  function updateLayout() {
    const { clutch, back } = layout.buttons
    guide.dataset.layout = layout.family
    guide.querySelectorAll('i').forEach((el, index) => {
      const name = index ? back : clutch
      el.setAttribute('aria-label', name)
      el.innerHTML = face(name, true)
    })
  }
  updateLayout()

  function hide(keepFocus = false) {
    if (!enabled) return
    enabled = false
    app.removeAttribute('data-gamepad')
    guide.hidden = true
    onDeviceChange()
    if (last?.matches('input')) last.removeAttribute('inputmode')
    if (!keepFocus && last === document.activeElement) last.blur()
    last = null
  }
  for (const type of ['pointerdown', 'keydown', 'wheel'])
    window.addEventListener(
      type,
      (event) => {
        if (type !== 'wheel') {
          const input = event.pointerType === 'touch' ? 'touch' : 'keys'
          if (app.dataset.input !== input) {
            app.dataset.input = input
            onDeviceChange()
          }
        }
        otherInput = true
        hide(type === 'keydown')
      },
      { capture: true, passive: true },
    )

  function focus(el) {
    if (last?.matches('input') && last !== el) last.removeAttribute('inputmode')
    last = el
    if (!el) return
    // In the launch lesson Cross holds the clutch instead of selecting.
    const label = el.matches('.tool')
      ? el.getAttribute('aria-label')
      : el.id === 'code'
        ? 'Keypad'
        : app.querySelector('[data-pedal]')
          ? 'Clutch'
          : 'Select'
    guide.querySelector('b').textContent = label
    guide.querySelector('[data-back-label]').textContent = app.querySelector(
      '[data-pad-back][data-a$="-skip"]',
    )
      ? 'Skip'
      : 'Back'
    if (el.matches('input')) el.setAttribute('inputmode', 'none')
    el.focus({ preventScroll: true })
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function initial(all, previous) {
    if (previous?.dataset.a) {
      const saved = all.find((el) => el.dataset.a === previous.dataset.a)
      if (saved) return saved
    }
    return (
      all.find((el) => el.hasAttribute('data-pad-default')) ||
      all.find((el) => el.closest('#sheet, nav')) ||
      all[0]
    )
  }

  return {
    hide,
    updateLayout,
    update(pad, screen, root) {
      const wake = !enabled
      if (pad.used || (pad.fresh && !otherInput)) enabled = true
      if (!enabled) return
      if (!root) {
        if (!guide.hidden) {
          guide.hidden = true
          app.removeAttribute('data-gamepad')
          last = null
        }
        return
      }
      const modal = app.querySelector(
        'dialog[open], [role="dialog"]:not([hidden]), [data-pad-menu]:not([hidden])',
      )
      root = modal || root
      const command = pad.command
      if (
        !command &&
        last?.isConnected &&
        !last.disabled &&
        last === document.activeElement &&
        root.contains(last)
      )
        return
      app.setAttribute('data-gamepad', '')
      if (wake) onDeviceChange()
      const groups = rows(root)
      const items = groups.flat()
      const current = items.find((el) => el === document.activeElement)
      guide.hidden = !groups.length
      guide.dataset.position = modal?.matches('.pad-code') ? 'dialog' : root === app ? screen : 'overlay'
      const start = current || initial(items, panel === screen ? last : null)
      panel = screen
      if (start !== last || !current) focus(start)
      if (!command) return
      if (command === 'back') {
        const back =
          items.find((el) => el.hasAttribute('data-pad-back')) || items.find((el) => el.dataset.a === 'back')
        back?.click()
      } else if (command === 'select') {
        // Never activate a choice we just focused after a repaint or handoff.
        if (wake || !current) return
        if (start.id === 'code') keypad(start)
        else if (start.hasAttribute('data-pad-scroll'))
          focus(items.find((el) => start.contains(el) && el !== start))
        else start.click()
      } else if (['up', 'down', 'left', 'right'].includes(command)) {
        const next = move(groups, start, command)
        if (next) {
          focus(next)
          // Cross remains the clutch during practice. Choose a hint with
          // left/right there, without changing the physical pedal context.
          if (
            next.closest('.hint-picker') &&
            app.querySelector('[data-pedal]') &&
            ['left', 'right'].includes(command)
          )
            next.click()
        }
      }
    },
  }
}
