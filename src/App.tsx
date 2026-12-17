import React, { useEffect, useMemo, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import {
  Laptop,
  ShieldCheck,
  AppWindow,
  KeyRound,
  History,
  Plus,
  LogOut,
  Monitor,
  Smartphone,
  TabletSmartphone,
  Globe,
} from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { handleFirestoreError, OperationType } from './lib/firebase';
import { buildOwnerQuery, seedSampleFleet } from './services/mdmService';
import type {
  AuditCommand,
  ChromeBrowserRecord,
  CompliancePolicy,
  EnrollmentToken,
  ManagedApp,
  ManagedDevice,
} from './types/mdm';
import { SignInView } from './components/SignInView';
import { DevicesView } from './components/DevicesView';
import { ChromeBrowsersView } from './components/ChromeBrowsersView';
import { PoliciesView } from './components/PoliciesView';
import { AppsView } from './components/AppsView';
import { EnrollmentView } from './components/EnrollmentView';
import { AuditLogView } from './components/AuditLogView';
import { DeviceInspectorDrawer } from './components/DeviceInspectorDrawer';
import { EnrollDeviceModal } from './components/EnrollDeviceModal';

type SectionTab = 'devices' | 'chrome' | 'policies' | 'apps' | 'enrollment' | 'audit';

function sortByCreatedAtDesc<T extends { createdAt?: { toMillis: () => number } }>(
  items: T[]
): T[] {
  return [...items].sort(
    (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)
  );
}

export default function App() {
  const { user, profile, authReady, signOutUser, refreshProfile } = useAuth();
  const [activeTab, setActiveTab] = useState<SectionTab>('devices');

  const [devices, setDevices] = useState<ManagedDevice[]>([]);
  const [policies, setPolicies] = useState<CompliancePolicy[]>([]);
  const [apps, setApps] = useState<ManagedApp[]>([]);
  const [tokens, setTokens] = useState<EnrollmentToken[]>([]);
  const [commands, setCommands] = useState<AuditCommand[]>([]);
  const [savedBrowsers, setSavedBrowsers] = useState<ChromeBrowserRecord[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);

  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const uid = user?.uid ?? null;
  const actorEmail = user?.email || profile?.email || 'admin@pwxglobal.com';

  useEffect(() => {
    if (!authReady || !uid) {
      setDevices([]);
      setPolicies([]);
      setApps([]);
      setTokens([]);
      setCommands([]);
      setSavedBrowsers([]);
      setLoadingDevices(false);
      return;
    }

    setLoadingDevices(true);

    const unsubDevices = onSnapshot(
      buildOwnerQuery('devices', uid, 100),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ManagedDevice, 'id'>),
        }));
        setDevices(sortByCreatedAtDesc(list));
        setLoadingDevices(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'devices')
    );

    const unsubPolicies = onSnapshot(
      buildOwnerQuery('policies', uid, 100),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CompliancePolicy, 'id'>),
        }));
        setPolicies(sortByCreatedAtDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'policies')
    );

    const unsubApps = onSnapshot(
      buildOwnerQuery('managedApps', uid, 100),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ManagedApp, 'id'>),
        }));
        setApps(sortByCreatedAtDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'managedApps')
    );

    const unsubTokens = onSnapshot(
      buildOwnerQuery('enrollmentTokens', uid, 100),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<EnrollmentToken, 'id'>),
        }));
        setTokens(sortByCreatedAtDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'enrollmentTokens')
    );

    const unsubCommands = onSnapshot(
      buildOwnerQuery('auditCommands', uid, 100),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuditCommand, 'id'>),
        }));
        setCommands(sortByCreatedAtDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'auditCommands')
    );

    const unsubBrowsers = onSnapshot(
      buildOwnerQuery('chromeBrowsers', uid, 100),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChromeBrowserRecord, 'id'>),
        }));
        setSavedBrowsers(sortByCreatedAtDesc(list));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'chromeBrowsers')
    );

    return () => {
      unsubDevices();
      unsubPolicies();
      unsubApps();
      unsubTokens();
      unsubCommands();
      unsubBrowsers();
    };
  }, [authReady, uid]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) ?? null,
    [devices, selectedDeviceId]
  );

  const selectedDeviceCommands = useMemo(() => {
    if (!selectedDevice) return [];
    return commands.filter((c) => c.deviceId === selectedDevice.id);
  }, [commands, selectedDevice]);

  const platformCounts = useMemo(() => {
    return {
      macOS: devices.filter((d) => d.platform === 'macOS').length,
      iOS: devices.filter((d) => d.platform === 'iOS').length,
      Android: devices.filter((d) => d.platform === 'Android').length,
      Windows: devices.filter((d) => d.platform === 'Windows').length,
    };
  }, [devices]);

  const handleSeedSampleFleet = async () => {
    if (!uid || seeding) return;
    setSeeding(true);
    try {
      await seedSampleFleet(uid, actorEmail);
      await refreshProfile();
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-500">
          Initializing PWX Global MDM...
        </div>
      </div>
    );
  }

  if (!user || !uid) {
    return <SignInView />;
  }

  const topNavItems: Array<{
    id: SectionTab;
    label: string;
  }> = [
    { id: 'devices', label: 'Devices' },
    { id: 'chrome', label: 'Chrome' },
    { id: 'policies', label: 'Policies' },
    { id: 'apps', label: 'Applications' },
    { id: 'audit', label: 'Audit Log' },
  ];

  const sidebarItems: Array<{
    id: SectionTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'devices', label: 'Devices', icon: Laptop },
    { id: 'chrome', label: 'Chrome Browsers', icon: Globe },
    { id: 'policies', label: 'Policies', icon: ShieldCheck },
    { id: 'apps', label: 'Applications', icon: AppWindow },
    { id: 'enrollment', label: 'Enrollment', icon: KeyRound },
    { id: 'audit', label: 'Audit Log', icon: History },
  ];

  const userInitials = (profile?.displayName || user.email || 'FA')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
        <button
          type="button"
          onClick={() => setActiveTab('devices')}
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          <img
            src="/assets/aistudio/New_Project__1__a335269c.png"
            alt="PWX Global"
            referrerPolicy="no-referrer"
            className="h-8 w-8 object-contain shrink-0"
          />
          <span>PWX Global</span>
        </button>

        <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary navigation">
          {topNavItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-green-800 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setEnrollOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Enroll Device</span>
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 flex">
        {/* Desktop Sidebar Rail (240px) */}
        <aside className="hidden lg:flex lg:w-60 shrink-0 bg-white border-r border-slate-200 flex-col justify-between p-5">
          <div className="space-y-6">
            <div className="space-y-1">
              <p className="px-2.5 text-xs font-semibold text-slate-400">Console Views</p>
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${active ? 'text-green-800' : 'text-slate-400'}`} />
                      <span>{item.label}</span>
                    </span>
                    {item.id !== 'chrome' && (
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {item.id === 'devices'
                          ? devices.length
                          : item.id === 'policies'
                          ? policies.length
                          : item.id === 'apps'
                          ? apps.length
                          : item.id === 'enrollment'
                          ? tokens.length
                          : commands.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <hr className="border-slate-200" />

            <div className="space-y-2.5 px-2.5">
              <p className="text-xs font-semibold text-slate-400">Fleet Breakdown</p>
              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Laptop className="w-3.5 h-3.5 text-slate-400" />
                    <span>macOS</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">{platformCounts.macOS}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                    <span>iOS</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">{platformCounts.iOS}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <TabletSmartphone className="w-3.5 h-3.5 text-slate-400" />
                    <span>Android</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">{platformCounts.Android}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Monitor className="w-3.5 h-3.5 text-slate-400" />
                    <span>Windows</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">{platformCounts.Windows}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center gap-2.5 pb-1">
              <img
                src="/assets/aistudio/New_Project_75b014de.png"
                alt="PWX Global Workspace"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">PWX Global MDM</p>
                <p className="text-xs text-slate-500 truncate">Enterprise Fleet</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={profile?.displayName || 'Administrator'}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-700 shrink-0">
                  {userInitials}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {profile?.displayName || user.displayName || 'Fleet Admin'}
                </p>
                <p className="text-xs text-slate-500 truncate">{actorEmail}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={signOutUser}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 p-6 lg:p-8 max-w-7xl mx-auto w-full">
          <div className="lg:hidden mb-6 pb-3 border-b border-slate-200 flex items-center justify-between gap-4">
            <span className="text-xs text-slate-500 truncate">{actorEmail}</span>
            <button
              type="button"
              onClick={signOutUser}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
          {activeTab === 'devices' && (
            <DevicesView
              devices={devices}
              loading={loadingDevices}
              hasSeededBefore={Boolean(profile?.seededSampleFleet)}
              seeding={seeding}
              onSeedSampleFleet={handleSeedSampleFleet}
              onSelectDevice={(d) => setSelectedDeviceId(d.id)}
              onOpenEnrollModal={() => setEnrollOpen(true)}
              onOpenEnrollment={() => setActiveTab('enrollment')}
            />
          )}
          {activeTab === 'chrome' && (
            <ChromeBrowsersView
              savedBrowsers={savedBrowsers}
              ownerId={uid}
              actorEmail={actorEmail}
            />
          )}
          {activeTab === 'policies' && (
            <PoliciesView
              policies={policies}
              devices={devices}
              ownerId={uid}
              actorEmail={actorEmail}
            />
          )}
          {activeTab === 'apps' && (
            <AppsView
              apps={apps}
              devices={devices}
              ownerId={uid}
              actorEmail={actorEmail}
            />
          )}
          {activeTab === 'enrollment' && (
            <EnrollmentView
              tokens={tokens}
              ownerId={uid}
              actorEmail={actorEmail}
              onOpenEnrollModal={() => setEnrollOpen(true)}
            />
          )}
          {activeTab === 'audit' && <AuditLogView commands={commands} />}
        </main>
      </div>

      <DeviceInspectorDrawer
        device={selectedDevice}
        ownerId={uid}
        actorEmail={actorEmail}
        deviceCommands={selectedDeviceCommands}
        onClose={() => setSelectedDeviceId(null)}
      />

      <EnrollDeviceModal
        open={enrollOpen}
        ownerId={uid}
        actorEmail={actorEmail}
        onClose={() => setEnrollOpen(false)}
      />
    </div>
  );
}
