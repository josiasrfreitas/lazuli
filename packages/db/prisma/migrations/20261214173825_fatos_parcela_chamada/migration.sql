-- CreateTable
CREATE TABLE "FatoParcela" (
    "id" UUID NOT NULL,
    "dia" DATE NOT NULL,
    "mes" DATE NOT NULL,
    "aluno" UUID,
    "turma" UUID,
    "estagio" UUID,
    "tipo" TEXT,
    "pagador" UUID,
    "previsto" INTEGER NOT NULL,
    "pago" INTEGER NOT NULL,
    "ajuste" INTEGER NOT NULL,
    "dispensada" BOOLEAN NOT NULL,

    CONSTRAINT "FatoParcela_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FatoChamada" (
    "id" UUID NOT NULL,
    "dia" DATE NOT NULL,
    "mes" DATE NOT NULL,
    "aluno" UUID,
    "turma" UUID,
    "estagio" UUID,
    "tipo" TEXT,
    "pagador" UUID,
    "presente" BOOLEAN NOT NULL,
    "ausente" BOOLEAN NOT NULL,
    "reposicao" BOOLEAN NOT NULL,
    "semestre" UUID NOT NULL,
    "valida" BOOLEAN NOT NULL,
    "faixa" TEXT NOT NULL,

    CONSTRAINT "FatoChamada_pkey" PRIMARY KEY ("id")
);
