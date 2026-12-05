import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { citizenApiClient } from '../services/apiClient';
import { DEFAULT_BANSOS_PROGRAMS } from '../constants';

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
  programs: DEFAULT_BANSOS_PROGRAMS,
  programsError: '',
});

export function PublicSiteSettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [wilayah, setWilayah] = useState([]);
  const [programs, setPrograms] = useState(DEFAULT_BANSOS_PROGRAMS);
  const [settingsError, setSettingsError] = useState('');
  const [wilayahError, setWilayahError] = useState('');
  const [programsError, setProgramsError] = useState('');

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

    const loadPrograms = () => citizenApiClient.get('/settings/programs')
      .then(({ data }) => {
        if (active && Array.isArray(data)) {
          setPrograms(data);
          setProgramsError('');
        }
      })
      .catch((error) => {
        if (active) setProgramsError(error.message || 'Daftar program bantuan gagal dimuat.');
      });
    loadPrograms();
    const handleProgramsUpdated = (event) => {
      if (Array.isArray(event.detail)) {
        setPrograms(event.detail);
        setProgramsError('');
      } else {
        loadPrograms();
      }
    };
    window.addEventListener('bansos-programs-updated', handleProgramsUpdated);
    const handleWilayahUpdated = (event) => {
      if (Array.isArray(event.detail)) {
        setWilayah(event.detail);
        setWilayahError('');
      } else {
        citizenApiClient.get('/wilayah')
          .then(({ data }) => {
            if (active && Array.isArray(data)) setWilayah(data);
          })
          .catch((error) => {
            if (active) setWilayahError(error.message || 'Daftar wilayah gagal dimuat.');
          });
      }
    };
    window.addEventListener('wilayah-updated', handleWilayahUpdated);

    return () => {
      active = false;
      window.removeEventListener('bansos-programs-updated', handleProgramsUpdated);
      window.removeEventListener('wilayah-updated', handleWilayahUpdated);
    };
  }, []);

  const value = useMemo(
    () => ({ settings, wilayah, settingsError, wilayahError, programs, programsError }),
    [settings, wilayah, settingsError, wilayahError, programs, programsError],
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
