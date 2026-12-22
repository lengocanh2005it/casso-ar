import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { useEffect, useState } from 'react';
import type { CopilotTurnResult } from '../api/copilot-api';
import {
  createGuidedDraft,
  recordGuidedEvent,
  useGuidedCustomers,
  useGuidedReceivables,
} from '../api/copilot-guided-api';
import type {
  GuidedCustomer,
  GuidedReceivable,
  OrganizationDefaultField,
} from '../types';
import { DRAFT_LANGUAGE_OPTIONS, DRAFT_TONE_OPTIONS } from '../types';

export function GuidedReminderFlow({
  conversationId,
  defaultTone,
  defaultLanguage,
  organizationDefaultFields = [],
  onCancel,
  onExit,
  onComplete,
}: {
  conversationId: string;
  defaultTone: DraftTone | null;
  defaultLanguage: DraftLanguage | null;
  organizationDefaultFields?: OrganizationDefaultField[];
  onCancel?: () => void;
  onExit?: () => void;
  onComplete?: (result: CopilotTurnResult) => void;
}) {
  const [flowId] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<'customer' | 'receivable' | 'options'>(
    'customer',
  );
  const [customer, setCustomer] = useState<GuidedCustomer | null>(null);
  const [receivable, setReceivable] = useState<GuidedReceivable | null>(null);
  const [tone, setTone] = useState<DraftTone | null>(defaultTone);
  const [language, setLanguage] = useState<DraftLanguage | null>(
    defaultLanguage,
  );
  const [orgDefaultFields, setOrgDefaultFields] = useState(
    organizationDefaultFields,
  );
  const markChosen = (field: OrganizationDefaultField) =>
    setOrgDefaultFields((fields) => fields.filter((item) => item !== field));
  const [customerSearch, setCustomerSearch] = useState('');
  const [receivableSearch, setReceivableSearch] = useState('');
  const [customerPage, setCustomerPage] = useState(1);
  const [receivablePage, setReceivablePage] = useState(1);
  const [creating, setCreating] = useState(false);
  const customers = useGuidedCustomers(customerSearch, customerPage);
  const receivables = useGuidedReceivables(
    customer?.id ?? '',
    receivableSearch,
    receivablePage,
  );
  useEffect(() => {
    void recordGuidedEvent(conversationId, { flowId, step: 'STARTED' });
  }, [conversationId, flowId]);
  if (step === 'customer')
    return (
      <section aria-label="Chọn khách hàng" className="space-y-3">
        <h2 className="font-semibold">Chọn khách hàng</h2>
        <p className="text-sm text-muted-foreground">
          Chọn khách hàng để bắt đầu nhắc thanh toán.
        </p>
        <input
          aria-label="Tìm khách hàng"
          value={customerSearch}
          onChange={(event) => {
            setCustomerSearch(event.target.value);
            setCustomerPage(1);
          }}
          placeholder="Tìm tên, mã số thuế hoặc email"
        />
        {customers.data?.items.map((item) => (
          <button
            className="block w-full rounded-lg border p-3 text-left"
            key={item.id}
            type="button"
            onClick={() => {
              setCustomer(item);
              setStep('receivable');
              void recordGuidedEvent(conversationId, {
                flowId,
                step: 'CUSTOMER_SELECTED',
                customerId: item.id,
              });
            }}
          >
            {item.name}
            <span className="block text-sm text-muted-foreground">
              {item.email}
            </span>
          </button>
        ))}
        {customers.data?.items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Không có khách hàng phù hợp.
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={customerPage <= 1}
            onClick={() => setCustomerPage((page) => page - 1)}
          >
            Trang trước
          </button>
          <button
            type="button"
            disabled={customerPage * 20 >= (customers.data?.total ?? 0)}
            onClick={() => setCustomerPage((page) => page + 1)}
          >
            Trang sau
          </button>
        </div>
        <button type="button" onClick={onExit}>
          Chuyển sang chat tự do
        </button>
        <button type="button" onClick={onCancel}>
          Hủy
        </button>
      </section>
    );
  if (step === 'receivable')
    return (
      <section aria-label="Chọn hóa đơn" className="space-y-3">
        <h2 className="font-semibold">Chọn hóa đơn</h2>
        <p>{customer?.name}</p>
        <input
          aria-label="Tìm hóa đơn"
          value={receivableSearch}
          onChange={(event) => {
            setReceivableSearch(event.target.value);
            setReceivablePage(1);
          }}
          placeholder="Tìm số hóa đơn"
        />
        {receivables.data?.items.map((item) => (
          <button
            className="block w-full rounded-lg border p-3 text-left"
            key={item.id}
            type="button"
            onClick={() => {
              setReceivable(item);
              setStep('options');
              void recordGuidedEvent(conversationId, {
                flowId,
                step: 'RECEIVABLE_SELECTED',
                customerId: customer?.id,
                receivableId: item.id,
              });
            }}
          >
            {item.invoiceNumber ?? 'Khoản phải thu'}
            <span className="block text-sm text-muted-foreground">
              Còn {item.remainingAmount.toLocaleString('vi-VN')} VNĐ
            </span>
          </button>
        ))}
        {receivables.data?.items.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Không có khoản phải thu phù hợp.
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={receivablePage <= 1}
            onClick={() => setReceivablePage((page) => page - 1)}
          >
            Trang trước
          </button>
          <button
            type="button"
            disabled={receivablePage * 20 >= (receivables.data?.total ?? 0)}
            onClick={() => setReceivablePage((page) => page + 1)}
          >
            Trang sau
          </button>
        </div>
        <button type="button" onClick={() => setStep('customer')}>
          Quay lại
        </button>
        <button type="button" onClick={onCancel}>
          Hủy
        </button>
      </section>
    );
  return (
    <section aria-label="Tùy chọn email" className="space-y-3">
      <h2 className="font-semibold">Tùy chọn email</h2>
      <p>{receivable?.invoiceNumber ?? 'Hóa đơn'}</p>
      <label>
        Giọng điệu
        <select
          aria-label="Giọng điệu"
          value={tone ?? '__default__'}
          onChange={(e) => {
            markChosen('tone');
            setTone(
              e.target.value === '__default__'
                ? null
                : (e.target.value as DraftTone),
            );
          }}
        >
          {DRAFT_TONE_OPTIONS.map((o) => (
            <option key={o.label} value={o.value ?? '__default__'}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Ngôn ngữ
        <select
          aria-label="Ngôn ngữ"
          value={language ?? '__default__'}
          onChange={(e) => {
            markChosen('language');
            setLanguage(
              e.target.value === '__default__'
                ? null
                : (e.target.value as DraftLanguage),
            );
          }}
        >
          {DRAFT_LANGUAGE_OPTIONS.map((o) => (
            <option key={o.label} value={o.value ?? '__default__'}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={creating}
        onClick={async () => {
          if (!customer || !receivable) return;
          setCreating(true);
          try {
            await recordGuidedEvent(conversationId, {
              flowId,
              step: 'OPTIONS_SELECTED',
              customerId: customer.id,
              receivableId: receivable.id,
              tone,
              language,
            });
            onComplete?.(
              await createGuidedDraft(conversationId, {
                flowId,
                customerId: customer.id,
                receivableId: receivable.id,
                tone,
                language,
                organizationDefaultFields: orgDefaultFields,
              }),
            );
          } finally {
            setCreating(false);
          }
        }}
      >
        {creating ? 'Đang soạn…' : 'Xem bản nháp'}
      </button>
      <button type="button" onClick={() => setStep('receivable')}>
        Quay lại
      </button>
      <button type="button" onClick={onCancel}>
        Hủy
      </button>
    </section>
  );
}
