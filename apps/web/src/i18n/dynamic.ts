type Lookup = (key: string) => string;

// Translate existing civil date labels without constructing local dates from
// São Paulo instants. Time slots and numeric date inputs keep the school format.
const months = new Map([
  ["janeiro", "January"],
  ["fevereiro", "February"],
  ["março", "March"],
  ["abril", "April"],
  ["maio", "May"],
  ["junho", "June"],
  ["julho", "July"],
  ["agosto", "August"],
  ["setembro", "September"],
  ["outubro", "October"],
  ["novembro", "November"],
  ["dezembro", "December"],
]);
const weekdays = new Map([
  ["domingo", "Sunday"],
  ["segunda-feira", "Monday"],
  ["terça-feira", "Tuesday"],
  ["quarta-feira", "Wednesday"],
  ["quinta-feira", "Thursday"],
  ["sexta-feira", "Friday"],
  ["sábado", "Saturday"],
]);

const shortLength = 3;
function abbreviate(labels: Map<string, string>): void {
  for (const [source, target] of labels) {
    labels.set(source.slice(0, shortLength), target.slice(0, shortLength));
  }
}
abbreviate(months);
abbreviate(weekdays);

function calendarLabel(text: string): string | undefined {
  const key = text.toLowerCase().replace(/\.$/u, "");
  const word = weekdays.get(key) ?? months.get(key);
  if (word) return word;
  return longDate(key) ?? schedule(text);
}

function longDate(key: string): string | undefined {
  const date =
    /^(?:([\p{L}-]+)\.?, )?(?:(\d{1,2}) (?:de )?)?(\p{L}+)\.?(?: (?:de )?(\d{4}))?$/u.exec(key);
  if (date) {
    const [, dayOfWeek, day, month, year] = date;
    const label = months.get(month ?? "");
    const weekday = weekdays.get(dayOfWeek ?? "");
    if (label && (!dayOfWeek || weekday)) {
      return [weekday && weekday + ",", day, label, year].filter(Boolean).join(" ");
    }
  }
  return undefined;
}

function schedule(text: string): string | undefined {
  if (/^(?:Seg|Ter|Qua|Qui|Sex|Sáb|Dom)(?:[ /,•:–\d-]|Seg|Ter|Qua|Qui|Sex|Sáb|Dom)+$/u.test(text)) {
    return text.replaceAll(
      /Seg|Ter|Qua|Qui|Sex|Sáb|Dom/gu,
      (day) => weekdays.get(day.toLowerCase()) ?? day,
    );
  }
  return undefined;
}

const countNouns = new Map([
  ["aluno", "student"],
  ["turma", "class"],
  ["docente", "teacher"],
  ["aula", "lesson"],
  ["dia", "day"],
  ["ano", "year"],
  ["hora", "hour"],
  ["item", "item"],
  ["itens", "item"],
  ["resultado", "result"],
  ["registro", "record"],
  ["falta", "absence"],
  ["nota", "grade"],
  ["parcela", "installment"],
  ["ocorrência", "incident"],
  ["pendência", "pending item"],
  ["anexo", "attachment"],
  ["contrato", "contract"],
  ["avaliação", "assessment"],
  ["avaliações", "assessment"],
  ["alunos avaliados", "assessed student"],
  ["alunos com dados", "student with data"],
  ["ocorrências abertas", "open incident"],
  ["ocorrência aberta", "open incident"],
]);

function nounForm(noun: string, singular: boolean): string | undefined {
  const english = countNouns.get(noun) ?? countNouns.get(noun.replace(/s$/u, ""));
  if (!english || singular) return english;
  if (english === "class") return "classes";
  if (english === "student with data") return "students with data";
  return english + "s";
}

const countPrefixes = new Map([
  ["Página", "Page"],
  ["Parcela", "Installment"],
  ["Ver", "View"],
]);

function countLabel(text: string): string | undefined {
  if (text === "de") return "of";
  if (/^\p{Ll}+$/u.test(text)) return nounForm(text, !text.endsWith("s"));
  return numberedLabel(text);
}

function numberedLabel(text: string): string | undefined {
  const count = /^(?:(Página|Parcela|Score:|Ver) )?(?:(\d+) )?(de )?(\d+)(?: ([\p{L} ]+))?$/u.exec(
    text,
  );
  if (!count) return undefined;
  const [, label, current, of, total, noun] = count;
  const prefix = label && (countPrefixes.get(label) ?? label);
  const range = [prefix, current, of && "of", total].filter(Boolean).join(" ");
  if (!noun) return range;
  if (/^selecionad[oa]s?$/u.test(noun)) return range + " selected";
  if (noun === "pagas") return range + " paid";
  const english = nounForm(noun, total === "1");
  return english && range + " " + english;
}

// Keep names, filenames and record identifiers opaque.
const recordActions = new Map([
  ["Abrir turma", "Open class"],
  ["Abrir perfil de", "Open profile for"],
  ["Abrir ficha de", "Open record for"],
  ["Abrir WhatsApp de", "Open WhatsApp for"],
  ["Continuar cadastro de", "Continue registration for"],
  ["Ações de", "Actions for"],
  ["Presença de", "Attendance for"],
  ["Realizado por", "Completed by"],
  ["Presente:", "Present:"],
  ["Falta:", "Absent:"],
  ["Nota de", "Grade for"],
  ["Observação sobre", "Note about"],
  ["Baixar", "Download"],
  ["Retirar", "Remove"],
  ["Abrir registro da aula de", "Open lesson record for"],
  ["Chamada de", "Attendance for"],
  ["Registro da aula de", "Lesson record for"],
  ["Remover filtro de aluno:", "Remove student filter:"],
]);

const fieldActions = new Map([
  ["Voltar para", "Back to"],
  ["Buscar", "Search"],
  ["Combinar", "Combine"],
  ["Gerenciar", "Manage"],
  ["Opções selecionadas de", "Selected options for"],
  ["Remover filtro", "Remove filter"],
  ["Remover livro", "Remove book"],
  ["Remover horário", "Remove time slot"],
  ["Limpar horário", "Clear time slot"],
  ["Limpar", "Clear"],
  ["Preencher:", "Fill in:"],
  ["Revisar:", "Review:"],
  ["Ordenar por:", "Sort by:"],
  ["Carregando", "Loading"],
  ["Sobre", "About"],
  ["Escolher data,", "Choose date,"],
  ["Selecionar", "Select"],
  ["Excluir", "Delete"],
  ["Editar", "Edit"],
  ["Remover", "Remove"],
  ["Abrir", "Open"],
]);

function actionLabel(text: string, lookup: Lookup): string | undefined {
  const account = /^Conta de (.+) · (Docente|Administração)$/u.exec(text);
  if (account)
    return account[1] + "’s account · " + (account[2] === "Docente" ? "Teacher" : "Administration");
  for (const [prefix, action] of recordActions) {
    if (text.startsWith(prefix + " ")) return action + text.slice(prefix.length);
  }
  for (const [prefix, action] of fieldActions) {
    if (!text.startsWith(prefix + " ")) continue;
    const field = text.slice(prefix.length + 1);
    return action + " " + (calendarLabel(field) ?? lookup(field));
  }
  return undefined;
}

const statusLabels = new Map([
  ["início", "start"],
  ["fim", "end"],
  ["presente", "present"],
  ["falta", "absent"],
]);

function translatePart(text: string, lookup: Lookup): string {
  const date = calendarLabel(text);
  if (date) return date;
  const count = countLabel(text);
  if (count) return count;
  const summary = summaryLabel(text);
  if (summary) return summary;
  return detailLabel(text, lookup);
}

function summaryLabel(text: string): string | undefined {
  const page = /^(.+) — página (\d+) de (\d+|…)$/u.exec(text);
  if (page) return page[1] + " — page " + page[2] + " of " + page[3];
  const period = /^Últimos (\d+) dias$/u.exec(text);
  if (period) return "Last " + period[1] + " days";
  const renewal = /^renova n[ao] (.+)$/u.exec(text)?.[1];
  if (renewal) return "renews on " + (weekdays.get(renewal) ?? renewal);
  const upcoming = /^Daqui a (\d+) dias$/u.exec(text);
  if (upcoming) return "In " + upcoming[1] + " days";
  const filters = /^Mais filtros, (\d+) ativos$/u.exec(text);
  if (filters) return "More filters, " + filters[1] + " active";
  return undefined;
}

function detailLabel(text: string, lookup: Lookup): string {
  const status = /^(.+): (presente|falta|início|fim)$/u.exec(text);
  if (status) {
    const [, subject = "", value = ""] = status;
    const field = value === "início" || value === "fim" ? lookup(subject) : subject;
    return field + ": " + (statusLabels.get(value) ?? value);
  }
  const score = /^(.+), score ([\d.,]+)\. Abrir aluno$/u.exec(text);
  if (score) return score[1] + ", score " + score[2] + ". Open student profile";
  const label = lookup(text);
  return label === text ? (actionLabel(text, lookup) ?? text) : label;
}

export function translateDynamic(text: string, lookup: Lookup): string {
  const listing = /^Exportar (.+) para Excel$/u.exec(text)?.[1];
  if (listing) {
    const title = listing.charAt(0).toUpperCase() + listing.slice(1);
    return "Export " + lookup(title).toLowerCase() + " to Excel";
  }
  if (text.startsWith("Conta de ")) return actionLabel(text, lookup) ?? text;
  // These separators join independent labels in breadcrumbs, titles and metric summaries.
  return text
    .split(/( · | \| Lazuli$)/u)
    .map((part) => translatePart(part, lookup))
    .join("");
}
