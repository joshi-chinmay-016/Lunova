'use client';

import React, { useState, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  useCompanySettings,
  useTeamMembers,
  useAIConfiguration,
} from '@/hooks/useSettings';
import { PageHeader } from '@/components/ui/PageHeader';
import { Tabs } from '@/components/ui/Tabs';
import { Card, CardHeader, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Badge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  Building2,
  Users,
  Sparkles,
  Save,
  CheckCircle2,
  Sliders,
} from 'lucide-react';

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get('tab') as any) || 'company';

  const [activeTab, setActiveTab] = useState<'company' | 'users' | 'ai'>(
    ['company', 'users', 'ai'].includes(initialTab) ? initialTab : 'company'
  );
  const [savedSuccess, setSavedSuccess] = useState(false);

  const company = useCompanySettings();
  const team = useTeamMembers();
  const ai = useAIConfiguration();

  // Redirect legacy /settings?tab=integrations links to the unified /integrations page
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const connectedParam = searchParams.get('connected');
    const errParam = searchParams.get('error');
    if (tabParam === 'integrations' || connectedParam === 'gmail' || errParam) {
      const qs = new URLSearchParams();
      if (connectedParam) qs.set('connected', connectedParam);
      if (errParam) qs.set('error', errParam);
      const qStr = qs.toString();
      router.replace(`/integrations${qStr ? `?${qStr}` : ''}`);
    }
  }, [searchParams, router]);

  // Local form state for Company
  const [companyForm, setCompanyForm] = useState({
    name: 'Lunetron Technologies Inc.',
    industry: 'Enterprise Cloud & AI Systems',
    contact_email: 'lokeshgowdads88@gmail.com',
    website: 'https://lunetron.com',
    default_owner: 'Lokesh Gowda',
    response_tone: 'Professional & Technical',
  });

  // Local form state for AI Config
  const [aiForm, setAiForm] = useState({
    provider: 'gemini-1.5-pro',
    temperature: 0.2,
    retrieval_similarity_threshold: 0.82,
    grounding_evaluator_enabled: true,
    strict_evidence_mode: true,
  });

  React.useEffect(() => {
    if (company.data) {
      setCompanyForm(company.data as any);
    }
  }, [company.data]);

  React.useEffect(() => {
    if (ai.data) {
      setAiForm(ai.data as any);
    }
  }, [ai.data]);

  const handleSaveCompany = (e: React.FormEvent) => {
    e.preventDefault();
    company.update(companyForm as any);
    triggerSuccess();
  };

  const handleSaveAI = (e: React.FormEvent) => {
    e.preventDefault();
    ai.update(aiForm as any);
    triggerSuccess();
  };

  const triggerSuccess = () => {
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  const tabs = [
    { id: 'company', label: 'Company Profile', icon: <Building2 className="w-3.5 h-3.5" /> },
    { id: 'users', label: 'Team & Permissions', icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'ai', label: 'AI Configuration', icon: <Sparkles className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Workspace Configuration"
        description="Manage workspace identity, user permissions, and generative AI parameters."
        breadcrumbs={[
          { label: 'Observatory', href: '/dashboard' },
          { label: 'Settings' },
        ]}
      />

      {savedSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2 animate-in fade-in duration-150">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>Settings saved successfully.</span>
        </div>
      )}

      {/* Tabs Switcher */}
      <Tabs tabs={tabs} activeTab={activeTab} onChange={(id) => setActiveTab(id as any)} />

      {/* Tab 1: Company Profile */}
      {activeTab === 'company' && (
        <Card>
          <form onSubmit={handleSaveCompany}>
            <CardHeader>
              <div>
                <h3 className="text-sm font-bold text-gray-900">Company Identity & Proposal Defaults</h3>
                <p className="text-[11px] text-gray-500">
                  Global organization details referenced in auto-generated proposal introductions
                </p>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Company Name"
                  value={companyForm.name}
                  onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })}
                  required
                />
                <Input
                  label="Industry Vertical"
                  value={companyForm.industry}
                  onChange={(e) => setCompanyForm({ ...companyForm, industry: e.target.value })}
                  required
                />
                <Input
                  label="Proposal Ingestion Email"
                  type="email"
                  value={companyForm.contact_email}
                  onChange={(e) => setCompanyForm({ ...companyForm, contact_email: e.target.value })}
                  required
                />
                <Input
                  label="Corporate Website"
                  value={companyForm.website}
                  onChange={(e) => setCompanyForm({ ...companyForm, website: e.target.value })}
                  required
                />
                <Input
                  label="Default Proposal Owner"
                  value={companyForm.default_owner}
                  onChange={(e) => setCompanyForm({ ...companyForm, default_owner: e.target.value })}
                  required
                />
                <Select
                  label="Default Response Tone"
                  options={[
                    { value: 'Professional & Technical', label: 'Professional & Technical (Recommended)' },
                    { value: 'Executive & Formal', label: 'Executive & Formal' },
                    { value: 'Concise & Direct', label: 'Concise & Direct' },
                  ]}
                  value={companyForm.response_tone}
                  onChange={(e) => setCompanyForm({ ...companyForm, response_tone: e.target.value as any })}
                />
              </div>
            </CardContent>

            <CardFooter className="justify-end">
              <Button
                variant="primary"
                size="md"
                type="submit"
                isLoading={company.isUpdating}
                leftIcon={<Save className="w-4 h-4" />}
              >
                Save Profile
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      {/* Tab 2: Team Members & Roles */}
      {activeTab === 'users' && (
        <Card>
          <CardHeader>
            <div>
              <h3 className="text-sm font-bold text-gray-900">Team Members & Access Control</h3>
              <p className="text-[11px] text-gray-500">
                Manage user permissions and proposal review authorizations (RBAC)
              </p>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            {team.isLoading ? (
              <div className="p-6 space-y-3">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8F9FA] border-y border-[#E2E5E9] text-gray-500 uppercase tracking-wider font-semibold text-[10px]">
                    <tr>
                      <th className="py-2.5 px-4">User</th>
                      <th className="py-2.5 px-4">Role</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5E9]">
                    {(team.data || []).map((member) => (
                      <tr key={member.id} className="hover:bg-gray-50/50 transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs shrink-0">
                              {member.name.charAt(0)}
                            </div>
                            <div>
                              <p className="font-semibold text-gray-900">{member.name}</p>
                              <p className="text-[11px] text-gray-500">{member.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-medium text-gray-700">{member.role}</span>
                        </td>
                        <td className="py-3 px-4">
                          <Badge variant={member.status === 'Active' ? 'success' : 'neutral'} size="sm">
                            {member.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Button variant="ghost" size="sm">
                            Edit Permissions
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tab 3: AI Configuration */}
      {activeTab === 'ai' && (
        <Card>
          <form onSubmit={handleSaveAI}>
            <CardHeader>
              <div>
                <h3 className="text-sm font-bold text-gray-900">Intelligence Engine Parameters</h3>
                <p className="text-[11px] text-gray-500">
                  Configure underlying LLM models, vector search thresholds, and grounding guardrails
                </p>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label="LLM Provider / Model"
                  options={[
                    { value: 'gemini-1.5-pro', label: 'Google Gemini 1.5 Pro (Configured)' },
                    { value: 'mock-enterprise', label: 'Local Deterministic Provider (Offline Mode)' },
                    { value: 'custom-azure-openai', label: 'Azure OpenAI Enterprise (Private Endpoint)' },
                  ]}
                  value={aiForm.provider}
                  onChange={(e) => setAiForm({ ...aiForm, provider: e.target.value as any })}
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-gray-700">
                      Temperature ({aiForm.temperature})
                    </label>
                    <span className="text-[10px] text-gray-400">Strict &lt;--&gt; Creative</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={aiForm.temperature}
                    onChange={(e) => setAiForm({ ...aiForm, temperature: parseFloat(e.target.value) })}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                  <p className="text-[11px] text-gray-500">
                    Lower values (0.1 - 0.3) produce strictly grounded factual responses for enterprise RFPs.
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-[#E2E5E9] space-y-3">
                <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                  Grounding &amp; Anti-Hallucination Guardrails
                </h4>

                <div className="space-y-2.5">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-gray-50/80 border border-gray-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiForm.grounding_evaluator_enabled}
                      onChange={(e) =>
                        setAiForm({ ...aiForm, grounding_evaluator_enabled: e.target.checked })
                      }
                      className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-gray-900">
                        Enable Grounding Evaluator
                      </p>
                      <p className="text-[11px] text-gray-500">
                        Automatically scores generated sentences against retrieved knowledge chunks and flags ungrounded statements.
                      </p>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-gray-50/80 border border-gray-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiForm.strict_evidence_mode}
                      onChange={(e) =>
                        setAiForm({ ...aiForm, strict_evidence_mode: e.target.checked })
                      }
                      className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-gray-900">
                        Strict Evidence Citation Mode
                      </p>
                      <p className="text-[11px] text-gray-500">
                        Mandates that every requirement answer specifies at least one verified document reference.
                      </p>
                    </div>
                  </label>
                </div>
              </div>
            </CardContent>

            <CardFooter className="justify-end">
              <Button
                variant="primary"
                size="md"
                type="submit"
                isLoading={ai.isUpdating}
                leftIcon={<Save className="w-4 h-4" />}
              >
                Save Configuration
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <React.Suspense fallback={<div className="p-8">Loading settings...</div>}>
      <SettingsContent />
    </React.Suspense>
  );
}
