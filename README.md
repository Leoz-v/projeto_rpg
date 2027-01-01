<div align="center">

# VTT

### A sua mesa de RPG, mesmo com cada um na sua casa

Mapas em 2D e 3D, fichas que se calculam sozinhas e combate com as regras aplicadas para você.<br>
Grátis, em português e com a campanha guardada no seu computador.

<a href="https://github.com/Leoz-v/projeto_rpg/releases/latest"><img src="docs/images/baixar.svg" alt="Baixar o VTT" width="260"></a>

Windows e Linux · [Como instalar](#como-instalar) · [Como jogar com amigos](#como-jogar-com-seus-amigos)

<img src="docs/images/mesa-3d.webp" alt="Combate num mapa 3D iluminado por tochas: heróis e monstros em volta de um altar, a ordem dos turnos no alto e o chat com as rolagens ao lado" width="100%">

</div>

## O que dá para fazer

### Explorar mapas em 2D e 3D

Use a imagem de mapa que você já tem ou construa um cenário em 3D dentro do app. O mesmo mapa 3D também abre visto de cima. Tochas iluminam, paredes bloqueiam a visão e a névoa esconde o que o grupo ainda não descobriu.

<img src="docs/images/mesa-2d.webp" alt="O mesmo combate visto de cima, em 2D, com os tokens sobre o grid" width="100%">

### Criar personagens sem fazer conta

Escolha espécie, classe, antecedente e magias. O app calcula vida, defesa, ataques e perícias, e mostra o que falta escolher ao subir de nível. Equipou um item mágico? O efeito dele já entra na ficha.

<table>
<tr>
<td width="50%"><img src="docs/images/ficha.webp" alt="Ficha de um guerreiro de nível 5, com atributos, ataques e características"></td>
<td width="50%"><img src="docs/images/magias.webp" alt="Aba de magias de uma maga de nível 7, com truques e magias por círculo"></td>
</tr>
</table>

### Lutar sem parar para consultar regras

O app cuida da iniciativa, dos acertos, do dano, das resistências e das condições. Os dados 3D rolam na tela e o resultado aparece no chat para a mesa. Golpes, projéteis e magias aparecem no mapa, com som. **A palavra final é sempre do mestre**, que pode confirmar ou corrigir.

### Mestrar com tudo à mão

- **330 criaturas, 339 magias e 258 itens mágicos** prontos para usar, além das 12 classes
- Encontros e tesouros sorteados na medida do grupo, ou pelas tabelas que você cola dos seus livros
- Encontros montados antes da sessão, escondidos até a hora de revelar
- Editores para criar suas próprias criaturas, magias, itens, classes e espécies
- Marcadores no mapa, armadilhas, viagens, saque e diário

## Como instalar

### Windows

1. Abra a [**página de download**](https://github.com/Leoz-v/projeto_rpg/releases/latest).
2. Em **Assets**, no fim da página, clique no arquivo que começa com **`VTT-Setup`** e termina com **`.exe`**. Os outros arquivos da lista não são para você.
3. Abra o arquivo baixado. O Windows pode mostrar o aviso azul "O Windows protegeu o computador". Isso acontece porque o app é gratuito e não tem um certificado pago. Clique em **Mais informações** e em **Executar assim mesmo**.
4. Siga o instalador. Pronto!

### Linux

1. Na [**página de download**](https://github.com/Leoz-v/projeto_rpg/releases/latest), baixe o arquivo que termina com **`.AppImage`**.
2. Nas propriedades do arquivo, permita que ele seja executado como programa.
3. Dê dois cliques para abrir.

Depois de instalado, o app se atualiza sozinho: ele baixa a versão nova e a instala quando você o fecha. Não há versão para Mac nem para celular.

## Como jogar com seus amigos

Todos instalam o mesmo app. Uma pessoa é o **mestre** e abre a mesa no computador dela; as outras entram como **jogadores**.

**1. Coloquem todos na mesma rede.** Quem está na mesma casa, no mesmo Wi-Fi, pode pular esta parte. À distância, usem um [programa de rede virtual](#programas-de-rede-virtual): todos instalam o mesmo e entram na mesma rede.

**2. O mestre abre a mesa.** Em **Mestre**, dê um nome à campanha e clique em **Hospedar mesa**. Se o Windows perguntar sobre o firewall, permita o acesso. Em **Sessão**, copie o endereço e mande para os amigos. Se aparecer mais de um, use o da rede virtual.

**3. Os jogadores entram.** Em **Jogador**, colem o endereço, escrevam o nome e cliquem em **Entrar na mesa**.

<img src="docs/images/entrada.webp" alt="Tela inicial do app, com as opções Mestre e Jogador e o formulário para hospedar uma mesa" width="100%">

Na primeira vez, um tutorial mostra onde fica cada coisa. Para revê-lo, use o botão **?** no canto superior direito. Ali também há guias avançados, um para cada ferramenta.

O mestre precisa deixar o app aberto durante a sessão. A campanha fica salva no computador dele.

### Programas de rede virtual

O VTT liga os computadores direto uns aos outros, sem servidor no meio. Na mesma casa, eles já se enxergam. À distância, um programa de rede virtual faz os computadores se enxergarem como se estivessem no mesmo Wi-Fi. Cada um ganha um endereço nessa rede, e é o endereço **do mestre** que os jogadores usam para entrar.

Escolham **um** destes. O Radmin VPN costuma ser o mais simples se todos usam Windows.

| Programa | Funciona em | Precisa de conta? | Uso grátis | Endereço do mestre |
| --- | --- | --- | --- | --- |
| [**Radmin VPN**](https://www.radmin-vpn.com/) | Só Windows | Não | Sem versão paga | Começa com `26.` |
| [**Tailscale**](https://tailscale.com/download) | Windows e Linux | Sim, cada pessoa | Até 6 pessoas, uso pessoal | Começa com `100.` |
| [**ZeroTier**](https://www.zerotier.com/download/) | Windows e Linux | Só quem cria a rede | Até 10 aparelhos, uso pessoal | O que aparece no programa |

**Radmin VPN:** o mestre cria uma rede, com nome e senha, e passa os dois aos amigos. Cada um escolhe entrar numa rede existente e digita o nome e a senha.

**Tailscale:** o mestre cria uma conta e convida os amigos por link, na página de usuários do site. Cada um aceita o convite, entra com a própria conta no programa e escolhe a rede do mestre.

**ZeroTier:** o mestre cria a rede no site e envia o código dela, de 16 caracteres. Cada um entra na rede com esse código, e o mestre autoriza cada computador no site.

O programa precisa estar ligado em todos os computadores durante a sessão. A senha da rede virtual não é a senha da mesa: esta é opcional e o mestre a escolhe no VTT. Os limites dos planos grátis são de dezembro de 2026 e podem mudar.

## Perguntas comuns

**É grátis mesmo?** Sim. Não há assinatura, anúncio nem versão paga, e o código é aberto.

**Preciso de internet?** Para jogar à distância, sim. Na mesma casa, basta a rede local.

**Quantas pessoas podem jogar?** O mestre e até 8 jogadores, por padrão. Ao abrir a mesa, o mestre pode aumentar esse limite para até 20.

**Quais regras ele usa?** As regras de 2024 do SRD 5.2.1, compatíveis com a 5ª edição. O conteúdo de outros livros não vem no app, mas você pode cadastrar o seu.

**Está tudo em português?** Os botões e as telas, sim. Os nomes e textos das regras, como magias e criaturas, estão em inglês, como no documento original.

**Não consigo entrar na mesa.** Confira se todos estão com a mesma versão do app e com a rede virtual ligada, e se o mestre permitiu o app no firewall do Windows.

**Algo deu errado. E agora?** Na tela **Sobre**, clique em **Copiar diagnóstico** e cole o texto num [relato de problema](https://github.com/Leoz-v/projeto_rpg/issues/new), contando o que aconteceu. É preciso ter uma conta no GitHub. Leia o texto antes de enviar, porque ele fica público e pode citar nomes da campanha.

## Para quem programa

O VTT é feito em TypeScript, com Electron, React e PixiJS. Para rodar o projeto e contribuir, veja o [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Licença

- **Código:** [MIT](LICENSE).
- **Conteúdo de regras:** vem do *System Reference Document 5.2.1* da Wizards of the Coast, licenciado sob [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode). Ele fica em `packages/rules-engine/src/srd/data/` e `packages/rules-engine/srd-source/`, e não está sob a licença MIT. A atribuição completa está no [`NOTICE`](NOTICE) e na tela "Sobre" do app.

Este projeto não é afiliado à Wizards of the Coast nem endossado por ela.
