export const getChartColors = (isDark: boolean) => {
  if (isDark) {
    return {
      primary: '#D6D9DE',
      secondary: '#AEB6C2',
      accent: '#EEF0F3',
      success: '#C7CBD1',
      warning: '#8E98A6',
      info: '#B9C0C9',
      danger: '#747F8E',
      neutral: '#687383',
      axis: '#AEB6C2',
      grid: '#303844',
      legendText: '#EEF0F3',
      employeeJoined: '#D6D9DE',
      employeeLeft: '#8E98A6',
      bars: [
        '#EEF0F3',
        '#D6D9DE',
        '#B9C0C9',
        '#9CA6B3',
        '#808B99',
        '#687383',
        '#525D6B',
      ],
      gradients: {
        start: '#D6D9DE',
        end: 'rgba(214, 217, 222, 0.04)',
      },
    }
  }

  return {
    primary: '#2A3038',
    secondary: '#505A66',
    accent: '#111418',
    success: '#3E4650',
    warning: '#69727D',
    info: '#505A66',
    danger: '#858C94',
    neutral: '#7C858F',
    axis: '#666C73',
    grid: '#C9C5BF',
    legendText: '#111418',
    employeeJoined: '#2A3038',
    employeeLeft: '#69727D',
    bars: [
      '#111418',
      '#2A3038',
      '#3E4650',
      '#505A66',
      '#69727D',
      '#858C94',
      '#A2A7AD',
    ],
    gradients: {
      start: '#2A3038',
      end: 'rgba(42, 48, 56, 0.04)',
    },
  }
}

export const isDarkTheme = (theme: string | undefined): boolean => {
  const darkThemes = ['charcoal', 'dark', 'system']
  return darkThemes.includes(theme || '')
}
