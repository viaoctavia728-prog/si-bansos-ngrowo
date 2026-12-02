import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { citizenApiClient } from '../services/apiClient';

const DEFAULT_SETTINGS = {
  public_contact: null,
  office_address: 'Kantor Balai Desa Ngrowo',
  office_hours: '08.00–15.00 WIB, hari kerja',
};

const PublicSiteSettingsContext = createContext({
  settings: DEFAULT_SETTINGS,
  wilayah: [],
  settingsError: '',
  wilayahError: '',
});

export function PublicSiteSettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [wilayah, setWilayah] = useState([]);
  const [settingsError, setSettingsError] = useState('');
  const [wilayahError, setWilayahError] = useState('');

  useEffect(() => {
    let active = true;
    citizenApiClient.get('/settings/public')
      .then(({ data }) => {
        if (active) {
          setSettings({ ...DEFAULT_SETTINGS, ...data });
          setSettingsError('');
        }
      })
      .catch((error) => {
        if (active) setSettingsError(error.message || 'Pengaturan layanan gagal dimuat.');
      });

    citizenApiClient.get('/wilayah')
      .then(({ data }) => {
        if (active && Array.isArray(data)) {
          setWilayah(data);
          setWilayahError('');
        }
      })
      .catch((error) => {
        if (active) setWilayahError(error.message || 'Daftar wilayah gagal dimuat.');
      });

    return () => { active = false; };
  }, []);

  const value = useMemo(
    () => ({ settings, wilayah, settingsError, wilayahError }),
    [settings, wilayah, settingsError, wilayahError],
  );
  return (
    <PublicSiteSettingsContext.Provider value={value}>
      {children}
    </PublicSiteSettingsContext.Provider>
  );
}

export function usePublicSiteSettings() {
  return useContext(PublicSiteSettingsContext);
}
