import { avatar } from './universe'
import { escape } from './markup'
import { rankingFor } from './scoring'

export function rankingMarkup(ranking: ReturnType<typeof rankingFor>) {
  return `<ol class="ranking-list" role="list">
    ${ranking.map(p => `<li class="person row"><span>${avatar(p.name)}${escape(p.name)}</span><b>${p.points}</b></li>`).join('')}
  </ol>`
}
