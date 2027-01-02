# Grandma OK APP — 阿嬤 OK

## Project Overview

阿嬤 OK 是一套社區匹克球活動管理平台，
提供球友、球團主辦人及球館管理者使用。

## Core Features

- 會員與角色權限管理
- 球團與球館管理
- 活動建立與場地申請
- 活動預約與出席管理
- 智慧排賽與輪休安排
- 比賽比分管理
- 活動相片管理

## Tech Stack

| Layer | Technology |
|---|---|
| Mobile | Flutter / Dart |
| Backend | NestJS / TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Infrastructure | Docker |
| Version Control | Git / GitHub |
| Scheduling | Python or TypeScript (TBD) |

## Architecture

Modular Monolith Architecture

## Design Baseline

- ER Diagram V1.2
- System Architecture Diagram V1.1

所有設計圖與技術文件見 [docs/README.md](docs/README.md)。

## Project Status

Phase A.4 - 會員註冊後端已完成，只在開發與測試環境開放；已正式結案。Phase A.5（GitHub Actions CI）設計已通過，尚未施工，須先完成 A.5.S 套件修復。

登入、活動、預約與 APP 介面都尚未施工。進度見 [施工進度表](docs/project/GrandmaOK_施工進度表.md)。
