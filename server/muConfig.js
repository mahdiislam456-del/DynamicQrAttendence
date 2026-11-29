const MU_DEPARTMENTS = ['CSE', 'SWE', 'EEE', 'DS', 'BA', 'ECO', 'ENG', 'JMS', 'LAW']
const MU_TERMS = ['Spring', 'Summer', 'Autumn']
const MU_STUDENT_ID_PATTERN = /^\d{3}-\d{3}-\d{3}$/
const AUTHORITY_EMAIL_PATTERN = /^metrouni\.edu\.bd[1-9]\d*@gmail\.com$/i
const HOD_EMAIL_PATTERN = /^hod\.dept\.metrouni\.bd[1-9]\d*@gmail\.com$/i
const MU_CAMPUS = { latitude: 24.9080, longitude: 91.9566, radiusMeters: 300, location: 'Bateshwar, Sylhet-3104' }

function getCurrentMUTerm(date = new Date()) {
  const month = date.getMonth() + 1
  if (month <= 4) return 'Spring'
  if (month <= 8) return 'Summer'
  return 'Autumn'
}

function getHaversineDistanceMeters(latitude, longitude, targetLatitude, targetLongitude) {
  const earthRadiusMeters = 6371000
  const toRadians = value => value * Math.PI / 180
  const deltaLatitude = toRadians(targetLatitude - latitude)
  const deltaLongitude = toRadians(targetLongitude - longitude)
  const a = Math.sin(deltaLatitude / 2) ** 2 + Math.cos(toRadians(latitude)) * Math.cos(toRadians(targetLatitude)) * Math.sin(deltaLongitude / 2) ** 2
  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function isWithinMUCampus(latitude, longitude) {
  if (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) return false
  return getHaversineDistanceMeters(Number(latitude), Number(longitude), MU_CAMPUS.latitude, MU_CAMPUS.longitude) <= MU_CAMPUS.radiusMeters
}

module.exports = { MU_DEPARTMENTS, MU_TERMS, MU_STUDENT_ID_PATTERN, AUTHORITY_EMAIL_PATTERN, HOD_EMAIL_PATTERN, MU_CAMPUS, getCurrentMUTerm, getHaversineDistanceMeters, isWithinMUCampus }