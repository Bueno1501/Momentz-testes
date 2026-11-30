
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

// Caminho do controller que será testado.
const controllerPath = path.resolve(
    __dirname,
    '../controllers/eventosController.js'
);

// Simulação do banco de dados.
const bancoSimulado = {
    query: () => {
        throw new Error('Consulta ao banco não configurada.');
    }
};

// Simulação do serviço Cloudflare R2.
const r2Simulado = {
    enviarArquivo: async () => {},
    gerarUrlTemporaria: async () => 'https://exemplo.test/convite'
};

// Substitui as dependências externas apenas
// durante o carregamento do controller.
const carregarController = () => {
    const carregarOriginal = Module._load;

    try {
        Module._load = function (request, parent, isMain) {
            if (parent?.filename === controllerPath) {
                if (request === '../config/db') {
                    return bancoSimulado;
                }

                if (request === '../services/r2Service') {
                    return r2Simulado;
                }
            }

            return carregarOriginal.apply(this, arguments);
        };

        delete require.cache[controllerPath];

        return require(controllerPath);
    } finally {
        Module._load = carregarOriginal;
    }
};

const { acessarEvento } = carregarController();

// Simula a resposta do Express.
function criarResposta() {
    return {
        statusCode: 200,
        dados: null,

        status(codigo) {
            this.statusCode = codigo;
            return this;
        },

        json(dados) {
            this.dados = dados;
            return this;
        }
    };
}

// TESTE 1: Código não informado.
test('Evento - rejeita código não informado', () => {
    const req = {
        body: {}
    };

    const res = criarResposta();

    acessarEvento(req, res);

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.dados, {
        erro: 'Código do evento não informado.'
    });
});

// TESTE 2: Código inexistente.
test('Evento - rejeita código inexistente', () => {
    bancoSimulado.query = (sql, parametros, callback) => {
        callback(null, []);
    };

    const req = {
        body: {
            codigo_evento: 'EVEINVALIDO'
        }
    };

    const res = criarResposta();

    acessarEvento(req, res);

    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.dados, {
        erro: 'Código do evento inválido.'
    });
});

// TESTE 3: Código válido.
test('Evento - permite acesso com código válido', () => {
    const eventoSimulado = {
        evento_id: 1,
        codigo_evento: 'EVE1234567',
        tipo_evento: 'Casamento',
        nome_administrador: 'Administrador Teste'
    };

    bancoSimulado.query = (sql, parametros, callback) => {
        assert.deepEqual(parametros, ['EVE1234567']);
        callback(null, [eventoSimulado]);
    };

    const req = {
        body: {
            codigo_evento: 'EVE1234567'
        }
    };

    const res = criarResposta();

    acessarEvento(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.dados.mensagem, 'Evento encontrado.');
    assert.deepEqual(res.dados.evento, eventoSimulado);
});

// TESTE 4: Erro na consulta ao banco.
test('Evento - retorna erro quando a consulta falha', () => {
    bancoSimulado.query = (sql, parametros, callback) => {
        callback(new Error('Falha simulada no banco'), null);
    };

    const req = {
        body: {
            codigo_evento: 'EVE1234567'
        }
    };

    const res = criarResposta();

    // Evita imprimir o erro simulado no terminal.
    const consoleErrorOriginal = console.error;

    try {
        console.error = () => {};

        acessarEvento(req, res);
    } finally {
        console.error = consoleErrorOriginal;
    }

    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.dados, {
        erro: 'Erro ao buscar evento.'
    });
});
