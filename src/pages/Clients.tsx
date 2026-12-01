import { useState } from 'react';
import { Client, db, brl } from '../lib/db';
import {
  Plus,
  Search,
  Scissors,
  Sparkles,
  Pencil
} from 'lucide-react';

const products = [
  {
    name: 'Argus Beauty',
    color: '#c4a07a',
    description: 'Gestão de salões de beleza'
  },
  {
    name: 'Argus Barber',
    color: '#153e69',
    description: 'Gestão de barbearias'
  }
];

const blank = {
  name: '',
  email: '',
  slug: '',
  product: 'Argus Beauty',
  monthly: 199.9,
  due_day: 10,
  color: '#c4a07a',
  logo_url: '',
  site_url: '',
  version: '1.0.0'
};

export default function Clients({
  clients,
  reload,
  notify
}: {
  clients: Client[];
  reload: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const [form, F] = useState<typeof blank | null>(null);
  const [id, I] = useState<string | null>(null);
  const [q, Q] = useState('');
  const [busy, B] = useState(false);
  const [filter, setFilter] = useState('todos');

  const set = (
    k: keyof typeof blank,
    v: string | number
  ) =>
    F(old => old ? { ...old, [k]: v } : old);

  function selectProduct(product: string) {
    const selected = products.find(
      p => p.name === product
    );

    F(old =>
      old
        ? {
            ...old,
            product,
            color: selected?.color || old.color
          }
        : old
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();

    if (!form) return;

    B(true);

    try {
      const payload = {
        ...form,
        name: form.name.trim(),
        email: form.email.trim(),
        slug: form.slug.trim().toLowerCase()
      };

      const r = id
        ? await db
            .from('clients')
            .update(payload)
            .eq('id', id)
        : await db
            .from('clients')
            .insert(payload);

      if (r.error) throw r.error;

      F(null);

      await reload();

      notify('Cliente salvo com sucesso.');

    } catch (e) {
      notify((e as Error).message);
    } finally {
      B(false);
    }
  }

  const filteredClients = clients.filter(c => {
    const search =
      `${c.name} ${c.email} ${c.product} ${c.slug}`
        .toLowerCase();

    const matchSearch = search.includes(
      q.toLowerCase()
    );

    const matchProduct =
      filter === 'todos' ||
      c.product === filter;

    return matchSearch && matchProduct;
  });

  const totalBeauty = clients.filter(
    c => c.product === 'Argus Beauty'
  ).length;

  const totalBarber = clients.filter(
    c => c.product === 'Argus Barber'
  ).length;

  return (
    <>
      {/* RESUMO DOS PRODUTOS */}

      <div className="grid sm:grid-cols-3 gap-4 mb-5">

        <button
          type="button"
          onClick={() => setFilter('todos')}
          className={`panel text-left ${
            filter === 'todos'
              ? 'ring-2 ring-blue-500'
              : ''
          }`}
        >
          <div className="muted">
            Total de clientes
          </div>

          <div className="text-3xl font-bold mt-2">
            {clients.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilter('Argus Beauty')}
          className={`panel text-left ${
            filter === 'Argus Beauty'
              ? 'ring-2 ring-pink-400'
              : ''
          }`}
        >
          <div className="flex items-center gap-2">
            <Sparkles
              size={20}
              style={{ color: '#d58ca8' }}
            />

            <b>Argus Beauty</b>
          </div>

          <div className="text-3xl font-bold mt-2">
            {totalBeauty}
          </div>

          <div className="muted text-sm mt-1">
            Salões de beleza
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilter('Argus Barber')}
          className={`panel text-left ${
            filter === 'Argus Barber'
              ? 'ring-2 ring-red-500'
              : ''
          }`}
        >
          <div className="flex items-center gap-2">
            <Scissors
              size={20}
              style={{ color: '#c52235' }}
            />

            <b>Argus Barber</b>
          </div>

          <div className="text-3xl font-bold mt-2">
            {totalBarber}
          </div>

          <div className="muted text-sm mt-1">
            Barbearias
          </div>
        </button>

      </div>

      {/* PESQUISA E NOVO CLIENTE */}

      <div className="flex flex-wrap gap-3 justify-between mb-4">

        <div className="flex items-center gap-2">

          <Search size={18} />

          <input
            placeholder="Pesquisar cliente"
            value={q}
            onChange={e => Q(e.target.value)}
          />

        </div>

        <button
          className="primary flex items-center gap-2"
          onClick={() => {
            I(null);

            const product =
              filter === 'Argus Barber'
                ? 'Argus Barber'
                : 'Argus Beauty';

            F({
              ...blank,
              product,
              color:
                product === 'Argus Barber'
                  ? '#153e69'
                  : '#c4a07a'
            });
          }}
        >
          <Plus size={17} />

          Novo cliente
        </button>

      </div>

      {/* FORMULÁRIO */}

      {form && (
        <form
          onSubmit={save}
          className="panel mb-5 grid gap-4"
        >

          <h2>
            {id
              ? 'Editar cliente'
              : 'Cadastrar novo sistema'}
          </h2>

          <div>

            <label>Selecione o produto</label>

            <div className="grid sm:grid-cols-2 gap-3 mt-2">

              {products.map(p => (

                <button
                  key={p.name}
                  type="button"
                  onClick={() => selectProduct(p.name)}
                  className={`border rounded-xl p-4 text-left transition ${
                    form.product === p.name
                      ? 'border-blue-500 ring-1 ring-blue-500'
                      : 'border-gray-500/30'
                  }`}
                >

                  <div className="flex items-center gap-3">

                    {p.name === 'Argus Beauty' ? (
                      <Sparkles
                        size={28}
                        style={{ color: '#d58ca8' }}
                      />
                    ) : (
                      <Scissors
                        size={28}
                        style={{ color: '#c52235' }}
                      />
                    )}

                    <div>
                      <b>{p.name}</b>

                      <div className="muted text-sm">
                        {p.description}
                      </div>
                    </div>

                  </div>

                </button>

              ))}

            </div>

          </div>

          <div className="grid sm:grid-cols-2 gap-4">

            <label>
              Empresa

              <input
                required
                value={form.name}
                onChange={e =>
                  set('name', e.target.value)
                }
              />
            </label>

            <label>
              E-mail corporativo

              <input
                required
                type="email"
                value={form.email}
                onChange={e =>
                  set('email', e.target.value)
                }
              />
            </label>

            <label>
              Identificador (slug)

              <input
                required
                pattern="[a-z0-9-]+"
                placeholder="minha-barbearia"
                value={form.slug}
                onChange={e =>
                  set('slug', e.target.value)
                }
              />
            </label>

            <label>
              Produto

              <select
                required
                value={form.product}
                onChange={e =>
                  selectProduct(e.target.value)
                }
              >

                {!products.some(
                  p => p.name === form.product
                ) && (
                  <option value={form.product}>
                    {form.product}
                  </option>
                )}

                {products.map(p => (
                  <option
                    key={p.name}
                    value={p.name}
                  >
                    {p.name}
                  </option>
                ))}

              </select>
            </label>

            <label>
              URL da logo

              <input
                type="url"
                value={form.logo_url}
                onChange={e =>
                  set('logo_url', e.target.value)
                }
              />
            </label>

            <label>
              URL do sistema

              <input
                type="url"
                value={form.site_url}
                onChange={e =>
                  set('site_url', e.target.value)
                }
              />
            </label>

            <label>
              Versão

              <input
                value={form.version}
                onChange={e =>
                  set('version', e.target.value)
                }
              />
            </label>

            <label>
              Mensalidade

              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={form.monthly}
                onChange={e =>
                  set(
                    'monthly',
                    Number(e.target.value)
                  )
                }
              />
            </label>

            <label>
              Dia do vencimento (1–28)

              <input
                type="number"
                min="1"
                max="28"
                required
                value={form.due_day}
                onChange={e =>
                  set(
                    'due_day',
                    Number(e.target.value)
                  )
                }
              />
            </label>

            <label>
              Cor da marca

              <input
                type="color"
                value={form.color}
                onChange={e =>
                  set('color', e.target.value)
                }
              />
            </label>

          </div>

          <div className="flex gap-2">

            <button
              className="primary"
              disabled={busy}
            >
              {busy
                ? 'Salvando...'
                : 'Salvar cliente'}
            </button>

            <button
              type="button"
              className="secondary"
              onClick={() => F(null)}
            >
              Cancelar
            </button>

          </div>

        </form>
      )}

      {/* LISTAGEM DE CLIENTES */}

      <div className="panel tablewrap">

        <table className="w-full">

          <thead>
            <tr>
              {[
                'Empresa',
                'Produto',
                'Mensalidade',
                'Licença',
                'Ações'
              ].map(x => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>

          <tbody>

            {filteredClients.map(c => (

              <tr key={c.id}>

                <td>
                  <b>{c.name}</b>

                  <div className="muted">
                    {c.email}
                  </div>
                </td>

                <td>

                  <div className="flex items-center gap-2">

                    {c.product === 'Argus Barber' ? (
                      <Scissors
                        size={17}
                        style={{ color: '#c52235' }}
                      />
                    ) : c.product === 'Argus Beauty' ? (
                      <Sparkles
                        size={17}
                        style={{ color: '#d58ca8' }}
                      />
                    ) : null}

                    <span>{c.product}</span>

                  </div>

                </td>

                <td>
                  {brl(c.monthly)}
                </td>

                <td>
                  <span className={'pill ' + c.status}>
                    {c.status === 'active'
                      ? 'Ativa'
                      : 'Suspensa'}
                  </span>
                </td>

                <td>

                  <button
                    className="secondary flex items-center gap-2"
                    onClick={() => {

                      I(c.id);

                      F(
                        Object.fromEntries(
                          Object.keys(blank).map(k => [
                            k,
                            c[k as keyof Client]
                          ])
                        ) as typeof blank
                      );

                    }}
                  >

                    <Pencil size={14} />

                    Editar

                  </button>

                </td>

              </tr>

            ))}

          </tbody>

        </table>

        {!filteredClients.length && (

          <p className="muted p-4">
            Nenhum cliente encontrado.
          </p>

        )}

      </div>
    </>
  );
}