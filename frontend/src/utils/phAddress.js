// src/utils/phAddress.js
// Same functions as '@aivangogh/ph-address', with one fix:
// Manila City has no barangays of its own in the package. Its barangays are listed under
// its 14 districts (Tondo I/II, Binondo, Quiapo, …), so the City of Manila got an empty list.
// getBarangaysByMunicipality() now collects them from the districts, e.g. "Barangay 1, Tondo I/II".
// Only the three functions the forms already use are needed, so it works with any package version.
import { getAllProvinces, getMunicipalitiesByProvince, getBarangaysByMunicipality as pkgBarangays } from '@aivangogh/ph-address'

export { getAllProvinces, getMunicipalitiesByProvince }

// City of Manila (PSGC 1380600000) and its districts
const MANILA = '1380600000'
const MANILA_DISTRICTS = [
  ['1380601000', 'Tondo I/II'], ['1380602000', 'Binondo'],   ['1380603000', 'Quiapo'],
  ['1380604000', 'San Nicolas'], ['1380605000', 'Santa Cruz'], ['1380606000', 'Sampaloc'],
  ['1380607000', 'San Miguel'], ['1380608000', 'Ermita'],    ['1380609000', 'Intramuros'],
  ['1380610000', 'Malate'],     ['1380611000', 'Paco'],      ['1380612000', 'Pandacan'],
  ['1380613000', 'Port Area'],  ['1380614000', 'Santa Ana'],
]

const safe = code => { try { return pkgBarangays(code) || [] } catch { return [] } }
const byNumber = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
const cache = {}

export function getBarangaysByMunicipality(code) {
  if (!code) return []
  if (cache[code]) return cache[code]
  let list = safe(code)
  if (!list.length && String(code) === MANILA) {
    list = MANILA_DISTRICTS.flatMap(([dCode, dName]) =>
      safe(dCode).map(b => ({ ...b, name: `${b.name}, ${dName}`, district: dName })))
  }
  cache[code] = [...list].sort(byNumber)
  return cache[code]
}