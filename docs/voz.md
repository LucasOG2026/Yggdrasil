# Voz local

A voz é opcional. Com ela, você fala com os agentes no Mundo e ouve as respostas. O resto do aplicativo funciona sem isso.

O [Whisper](https://huggingface.co/openai/whisper-large-v3-turbo) entende a sua fala e o [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) lê as respostas. Os dois rodam no seu computador e o áudio não sai dele. O texto entendido é enviado ao agente, como se você tivesse digitado, e segue as regras do fornecedor desse agente.

## O que você precisa

- Python 3.11 ou 3.12, de 64 bits.
- Internet na primeira vez, para baixar os modelos do Hugging Face.
- Espaço em disco. Só o modelo do Whisper tem cerca de 1,6 GB, sem contar o PyTorch.
- Uma placa de vídeo NVIDIA com CUDA é recomendada. Sem ela, o Whisper usa o processador e fica mais lento.

## Instalar

O Yggdrasil ainda não tem um instalador para a voz. No PowerShell:

```powershell
$voz = "$env:LOCALAPPDATA\Yggdrasil\voz"
py -3.12 -m venv "$voz\venv"
& "$voz\venv\Scripts\python.exe" -m pip install --upgrade pip
& "$voz\venv\Scripts\python.exe" -m pip install torch
& "$voz\venv\Scripts\python.exe" -m pip install numpy transformers accelerate kokoro
```

Para usar a placa de vídeo, troque a linha do `torch` pelo comando que o [site do PyTorch](https://pytorch.org/get-started/locally/) indicar para Windows, Pip e a sua versão do CUDA.

Confira:

```powershell
& "$voz\venv\Scripts\python.exe" -c "import torch, transformers, kokoro; print(torch.cuda.is_available())"
```

`True` indica que a placa de vídeo será usada. `False` indica que será o processador.

Se você já tem um Python com esses pacotes, aponte para ele com `YGG_VOZ_PYTHON`, antes de abrir o aplicativo:

```powershell
$env:YGG_VOZ_PYTHON = "D:\minha-voz\Scripts\python.exe"
npm start
```

## Usar

1. Abra o Mundo e clique no botão do microfone, ao lado da caixa de mensagem.
2. Espere os modelos carregarem. A primeira vez demora mais por causa do download.
3. Libere o microfone no Windows, se for pedido.
4. Clique no botão para abrir o microfone ou segure V para falar.
5. Fale com o agente escolhido ou, caminhando, com quem estiver perto de você.

A fala é entendida em português, e cada trecho é cortado em 30 segundos. Cada agente tem um timbre e um ritmo próprios.

O serviço desliga sozinho depois de 30 minutos sem uso, para liberar a memória, e também quando o Yggdrasil é encerrado.

## Configurar

| Variável | Para que serve | Padrão |
|---|---|---|
| `YGG_VOZ_PYTHON` | Python usado pela voz | `%LOCALAPPDATA%\Yggdrasil\voz\venv\Scripts\python.exe` |
| `YGG_VOZ_MODELOS` | Pasta do modelo do Whisper | `%LOCALAPPDATA%\Yggdrasil\voz\modelos` |
| `YGG_VOZ_HF` | Pasta do Hugging Face, usada pelo Kokoro | `%LOCALAPPDATA%\Yggdrasil\voz\hf` |
| `YGG_VOZ_PORT` | Porta do serviço local | `8742` |

Se você mudou a pasta de dados com `YGG_DATA_DIR`, os padrões acima passam a ficar dentro dela.

## Problemas

| Sintoma | O que verificar |
|---|---|
| "Voz indisponível" | O Python não está no caminho esperado. Confira a instalação ou `YGG_VOZ_PYTHON` |
| "Com problema" | A fala ou a audição não carregou. Confira os pacotes, a internet e o espaço em disco |
| A voz liga e logo desliga | Veja a mensagem em **Ajustes**, na aba **Voz** do Mundo. Outro programa pode estar usando a porta 8742 |
| Nada é entendido | Confira o microfone no Windows. Sons muito curtos ou baixos são ignorados |
| Demora para responder | O Whisper pode estar no processador. Repita o teste da instalação |

## Remover

Encerre o Yggdrasil e apague a pasta `voz` dentro da pasta de dados. As outras informações do aplicativo não ficam nela.

## Como funciona

O aplicativo inicia `resources/voz/voz_mundo.py` só quando você liga a voz. O serviço atende apenas em `127.0.0.1` e exige uma senha sorteada a cada execução.
