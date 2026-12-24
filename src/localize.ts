import englishRules from './rules.en.html?raw'
import italianRules from './rules.it.html?raw'
import { language, t } from './i18n'
import { $ } from './markup'

export const languagePicker = $<HTMLSelectElement>('#language')

export function localizePage() {
  document.documentElement.lang = language
  languagePicker.value = language
  $('#language-label').textContent = t('Language')
  $<HTMLMetaElement>('meta[name="description"]').content =
    t('Arrange seven words between two poles and see how closely you match the other players.')
  $('#room-code').setAttribute('aria-label', t('Copy room code'))
  $('#ranking-open').setAttribute('aria-label', t('Standings'))
  $('#ranking-open').title = t('Standings')
  $('#ranking-open span').textContent = $('#ranking-title').textContent = t('Standings')
  $('#pair-title').textContent = t('Pair comparison')
  $('#ranking-dialog button').textContent = $('#pair-dialog button').textContent = t('Close')
  $('#help').setAttribute('aria-label', t('Rules'))
  $('#help span').textContent = $('#rules-title').textContent = t('Rules')
  $('#settings-open').setAttribute('aria-label', t('Settings'))
  $('#settings-open').title = $('#settings-title').textContent = t('Settings')
  $('#theme-label').textContent = t('Night mode')
  $('#sound-label').textContent = t('Sounds')
  $('#haptics-label').textContent = t('Haptic feedback')
  $('#settings button').textContent = t('Close')
  $('#offline-practice').textContent = t('Offline practice')
  $('#rules-body').innerHTML = language === 'it' ? italianRules : englishRules
  $('#rules button').textContent = t('Got it')
  $('#leave').textContent = t('Leave')
  $('#ai-title').textContent = t('Add GravitAI')
  $('#ai-form label').textContent = t('AI access code')
  $('#ai-pin').title = t('Enter eight digits')
  $('#ai-form button').textContent = t('Add')
  $('#ai-dialog form[method="dialog"] button').textContent = $('#confirm [value="cancel"]').textContent = t('Cancel')
}

// Native form validation otherwise follows the browser locale, even after a switch.
document.addEventListener('invalid', event => {
  const field = event.target
  if (!(field instanceof HTMLInputElement)) return
  const hint = field.id === 'name' ? t('Enter your name.') : field.title
  field.setCustomValidity(hint)
}, true)

document.addEventListener('input', event => {
  if (event.target instanceof HTMLInputElement) event.target.setCustomValidity('')
})
