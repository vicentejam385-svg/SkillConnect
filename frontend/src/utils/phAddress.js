// src/utils/phAddress.js
// Same functions as '@aivangogh/ph-address', with one fix:
// Manila City has no barangays of its own in the package. Its 897 barangays are listed under
// its 14 districts (Tondo I/II, Binondo, Quiapo, …), so the City of Manila got an empty list.
// getBarangaysByMunicipality() now collects them from the districts, e.g. "Barangay 1, Tondo I/II".
import * as ph from '@aivangogh/ph-address'

export const {
  getAllProvinces, getMunicipalitiesByProvince, getAllMunicipalities, getAllBarangays, getAllRegions,
  getProvinceByCode, getMunicipalityByCode, getBarangayByCode, getProvincesByRegion, getRegionByCode,
} = ph

const byNumber = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
const cache = {}

export function getBarangaysByMunicipality(code) {
  if (!code) return []
  if (cache[code]) return cache[code]
  let list = ph.getBarangaysByMunicipality(code) || []
  if (!list.length) {
    // A city split into districts (Manila): its districts point to the city as their "province"
    const districts = (ph.getAllMunicipalities() || []).filter(m => String(m.provinceCode) === String(code))
    list = districts.flatMap(d =>
      (ph.getBarangaysByMunicipality(d.psgcCode) || []).map(b => ({ ...b, name: `${b.name}, ${d.name}`, district: d.name }))
    )
  }
  cache[code] = [...list].sort(byNumber)
  return cache[code]
}