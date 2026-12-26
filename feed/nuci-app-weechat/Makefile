# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=weechat
NUCI_APP_TITLE:=NuCI app: WeeChat Headless IRC Relay
NUCI_APP_DEPENDS:=+weechat +px5g-mbedtls
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
