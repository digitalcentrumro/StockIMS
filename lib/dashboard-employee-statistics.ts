import {
  endOfDay,
  endOfQuarter,
  format,
  startOfDay,
  startOfQuarter,
  subDays,
  subQuarters,
} from 'date-fns'

export interface EmployeeDateRecord {
  startDate: Date | string
  endDate?: Date | string | null
}

function isWithin(date: Date, start: Date, end: Date) {
  return date >= start && date <= end
}

export function buildDashboardEmployeeStatistics(
  employees: readonly EmployeeDateRecord[],
  referenceDate = new Date(),
) {
  const todayStart = startOfDay(referenceDate)
  const todayEnd = endOfDay(referenceDate)
  const parsedEmployees = employees.map((employee) => ({
    startDate: new Date(employee.startDate),
    endDate: employee.endDate ? new Date(employee.endDate) : null,
  }))

  const daily = Array.from({ length: 7 }, (_, index) => {
    const start = startOfDay(subDays(referenceDate, 6 - index))
    const end = endOfDay(start)
    return {
      date: format(start, 'MMM dd'),
      joined: parsedEmployees.filter((employee) => isWithin(employee.startDate, start, end)).length,
      left: parsedEmployees.filter((employee) => employee.endDate && isWithin(employee.endDate, start, end)).length,
    }
  })

  const weekly = Array.from({ length: 4 }, (_, index) => {
    const start = startOfDay(subDays(referenceDate, 27 - index * 7))
    const end = index === 3 ? todayEnd : endOfDay(subDays(start, -6))
    return {
      week: `${format(start, 'MMM dd')} - ${format(end, 'MMM dd')}`,
      joined: parsedEmployees.filter((employee) => isWithin(employee.startDate, start, end)).length,
      left: parsedEmployees.filter((employee) => employee.endDate && isWithin(employee.endDate, start, end)).length,
    }
  })

  const quarterly = Array.from({ length: 4 }, (_, index) => {
    const start = startOfQuarter(subQuarters(referenceDate, 3 - index))
    const naturalEnd = endOfQuarter(start)
    const end = naturalEnd > todayEnd ? todayEnd : naturalEnd
    return {
      quarter: `Q${Math.floor(start.getMonth() / 3) + 1} ${start.getFullYear()}`,
      joined: parsedEmployees.filter((employee) => isWithin(employee.startDate, start, end)).length,
      left: parsedEmployees.filter((employee) => employee.endDate && isWithin(employee.endDate, start, end)).length,
    }
  })

  const currentYear = referenceDate.getFullYear()
  const yearly = Array.from({ length: 5 }, (_, index) => {
    const year = currentYear - 4 + index
    const start = new Date(year, 0, 1)
    const naturalEnd = new Date(year, 11, 31, 23, 59, 59, 999)
    const end = naturalEnd > todayEnd ? todayEnd : naturalEnd
    return {
      year: String(year),
      joined: parsedEmployees.filter((employee) => isWithin(employee.startDate, start, end)).length,
      left: parsedEmployees.filter((employee) => employee.endDate && isWithin(employee.endDate, start, end)).length,
    }
  })

  return { daily, weekly, quarterly, yearly, rangeStart: todayStart }
}
