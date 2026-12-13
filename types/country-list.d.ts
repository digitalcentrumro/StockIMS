declare module 'country-list' {
  const countryList: {
    getNames(): Record<string, string>
    getName(code: string): string | undefined
    getCode(name: string): string | undefined
    getCodes(): string[]
  }
  export default countryList
}

