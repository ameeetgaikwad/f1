export const defaultDifficulty = 'intermediate'
export const difficulties = {
  beginner: { name: 'Beginner', pace: 0.8, detail: 'AI brake early and take corners slowly.' },
  intermediate: { name: 'Intermediate', pace: 0.91, detail: 'AI carry more speed through corners.' },
  hard: { name: 'Hard', pace: 1, detail: 'AI brake late and push for the fastest laps.' },
}

export const validDifficulty = (value, fallback = defaultDifficulty) =>
  typeof value === 'string' && Object.hasOwn(difficulties, value) ? value : fallback
