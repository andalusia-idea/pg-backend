## 3. Module plan

Ported in dependency order. Each is self-contained: `controller` → `service` → `dto/`.

```
apps/dashboard/src/
├── shared/                  # ResponseDto, pagination, exceptions, filters, DTO decorators, DateHelper
├── auth/                    # JWT + local strategies, guards, decorators, POST /login   (endpoint 1)
└── modules/
    ├── permission/          # 2-3
    ├── user/                # 4-6    profile, register-merchant, register-agent
    ├── agent-detail/        # 7-10
    ├── merchant-detail/     # 11-14
    ├── merchant-signature/  # 15-16, 39
    ├── config-agent/        # 17
    ├── config-common/       # 18
    ├── config-fee/          # 19
    ├── config-merchant/     # 20-23
    ├── balance/             # 24-28
    ├── transaction-shared/  #        filter DTO, fee-detail DTO, date-range + fee-total helpers
    ├── purchase/            # 29, 42-44 (42-44 stubbed 2026-08-26)
    ├── topup/               # 30-33  (31/32/33 not yet implemented)
    ├── withdraw/            # 34-35, 40-41  (35 not yet implemented; 40-41 stubbed 2026-08-26)
    ├── disbursement/        # 36, 45-47 (45-47 stubbed 2026-08-26)
    └── settlement/          # 37-38, 48 (48 stubbed 2026-08-26)
```

`login` lives in `auth/` rather than `modules/` because that folder also holds the strategies and guards every other module depends on.

Write-path modules (`user`, `agent-detail`, `merchant-detail`, `merchant-signature`, `config-merchant`, `topup`, `withdraw`) use `PrismaMaster`. Everything else is `PrismaSlave`.

---
